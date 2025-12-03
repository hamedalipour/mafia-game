const WebSocket = require('ws');
const http = require('http');
const path = require('path');
const fs = require('fs');

const server = http.createServer((req, res) => {
    // Simple static file server
    let filePath = '.' + req.url;
    if (filePath === './') filePath = './index.html';

    const extname = String(path.extname(filePath)).toLowerCase();
    const mimeTypes = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
    };

    const contentType = mimeTypes[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                res.writeHead(404);
                res.end('404 Not Found');
            } else {
                res.writeHead(500);
                res.end('500 Internal Server Error');
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

const wss = new WebSocket.Server({ server });

// Game rooms storage
const rooms = new Map();

// Player class
class Player {
    constructor(name, ws) {
        this.name = name;
        this.ws = ws;
        this.role = null;
        this.alive = true;
        this.voted = false;
        this.vote = null;
    }
}

// Room class
class Room {
    constructor(name, host) {
        this.name = name;
        this.host = host;
        this.players = [];
        this.gameStarted = false;
        this.phase = 'waiting';
        // Phases: waiting, introDay, introNight, day, voting_preliminary, defense, voting_final, night
        this.dayCount = 0;
        this.turnIndex = 0; // For speaking turns
        this.turnTimer = null;
        this.currentSpeaker = null;
        this.nominees = []; // Players nominated for defense
        this.nightActions = {
            mafiaVotes: new Map(),
            detectiveCheck: null,
            doctorSave: null
        };
        this.votes = new Map();
    }

    addPlayer(player) {
        this.players.push(player);
        this.broadcastPlayersUpdate();
    }

    removePlayer(playerName) {
        this.players = this.players.filter(p => p.name !== playerName);
        this.broadcastPlayersUpdate();

        // If current speaker leaves, skip turn
        if (this.currentSpeaker === playerName) {
            clearTimeout(this.turnTimer);
            this.nextTurn();
        }
    }

    broadcastPlayersUpdate() {
        const playerData = this.players.map(p => ({ name: p.name }));
        this.broadcast({
            type: 'playersUpdate',
            players: playerData
        });
    }

    broadcast(data, excludePlayer = null) {
        this.players.forEach(player => {
            if (player !== excludePlayer && player.ws.readyState === WebSocket.OPEN) {
                player.ws.send(JSON.stringify(data));
            }
        });
    }

    sendToPlayer(playerName, data) {
        const player = this.players.find(p => p.name === playerName);
        if (player && player.ws.readyState === WebSocket.OPEN) {
            player.ws.send(JSON.stringify(data));
        }
    }

    startGame() {
        if (this.players.length < 4) {
            return false;
        }

        this.gameStarted = true;
        this.assignRoles();

        // Start with Introduction Day
        this.startIntroDay();

        return true;
    }

    assignRoles() {
        const playerCount = this.players.length;
        let roles = [];

        if (playerCount <= 5) {
            roles = ['mafia', 'detective', 'doctor', 'citizen', 'citizen'];
        } else if (playerCount <= 7) {
            roles = ['mafia', 'mafia', 'detective', 'doctor', 'citizen', 'citizen', 'citizen'];
        } else {
            const mafiaCount = Math.floor(playerCount / 3);
            roles = Array(mafiaCount).fill('mafia');
            roles.push('detective', 'doctor');
            const citizenCount = playerCount - roles.length;
            roles.push(...Array(citizenCount).fill('citizen'));
        }

        roles = roles.slice(0, playerCount);
        for (let i = roles.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [roles[i], roles[j]] = [roles[j], roles[i]];
        }


        this.players.forEach((player, index) => {
            player.role = roles[index];

            const message = {
                type: 'gameStarted',
                role: player.role,
                gameState: this.getGameState()
            };

            // Send teammate names to Mafia members
            if (player.role === 'mafia') {
                const teammates = this.players
                    .filter(p => p.role === 'mafia' && p.name !== player.name)
                    .map(p => p.name);
                message.teammates = teammates;
            }

            player.ws.send(JSON.stringify(message));
        });
    }

    startIntroDay() {
        this.phase = 'introDay';
        this.broadcast({
            type: 'phaseChange',
            gameState: this.getGameState(),
            message: 'روز معارفه شروع شد. بازیکنان به نوبت صحبت می‌کنند.'
        });

        this.turnIndex = -1;
        this.nextTurn();
    }

    nextTurn() {
        // Clear previous timer
        if (this.turnTimer) clearTimeout(this.turnTimer);

        // Find next alive player
        let nextPlayer = null;
        let attempts = 0;
        const startIndex = this.turnIndex;

        while (!nextPlayer && attempts < this.players.length) {
            this.turnIndex = (this.turnIndex + 1) % this.players.length;
            const p = this.players[this.turnIndex];
            if (p.alive) {
                nextPlayer = p;
            }
            attempts++;
        }

        // Check if we've completed a full round (back to start after going through everyone)
        // We've completed a round if:
        // 1. We're back at index 0 AND
        // 2. We started from a non-zero index (meaning we've looped)
        const completedRound = this.turnIndex === 0 && startIndex >= 0 && startIndex !== this.players.length - 1;

        if (completedRound && this.phase === 'introDay') {
            this.startIntroNight();
            return;
        }

        if (completedRound && this.phase === 'day') {
            this.startPreliminaryVoting();
            return;
        }

        if (nextPlayer) {
            this.currentSpeaker = nextPlayer.name;
            this.broadcast({
                type: 'turnChange',
                speaker: this.currentSpeaker,
                duration: 60 // 60 seconds
            });

            this.turnTimer = setTimeout(() => {
                this.nextTurn();
            }, 60000);
        }
    }

    startIntroNight() {
        this.phase = 'introNight';
        this.currentSpeaker = null;
        clearTimeout(this.turnTimer);

        this.broadcast({
            type: 'phaseChange',
            gameState: this.getGameState(),
            message: 'شب معارفه. مافیاها بیدار می‌شوند...'
        });

        // Send Mafia teammates info
        const mafias = this.players.filter(p => p.role === 'mafia');
        const mafiaNames = mafias.map(p => p.name).join(', ');
        mafias.forEach(p => {
            this.sendToPlayer(p.name, {
                type: 'chat',
                sender: 'سیستم',
                message: `هم‌تیمی‌های شما: ${mafiaNames}`
            });
        });

        setTimeout(() => this.startDayPhase(), 10000);
    }

    startDayPhase() {
        this.phase = 'day';
        this.dayCount++;
        this.resetVotes();
        this.turnIndex = -1; // Reset turn index

        this.broadcast({
            type: 'phaseChange',
            gameState: this.getGameState(),
            message: `روز ${this.dayCount} شروع شد. صحبت کنید!`
        });

        this.nextTurn();
    }

    startPreliminaryVoting() {
        this.phase = 'voting_preliminary';
        this.currentSpeaker = null;
        clearTimeout(this.turnTimer);
        this.resetVotes();

        this.broadcast({
            type: 'phaseChange',
            gameState: this.getGameState(),
            message: 'رأی‌گیری اولیه شروع شد. می‌توانید به چند نفر رأی دهید.'
        });

        // 30 seconds for voting
        setTimeout(() => this.resolvePreliminaryVotes(), 30000);
    }

    handleVote(playerName, target) {
        // Restrict voting during intro
        if (this.phase === 'introDay' || this.phase === 'introNight') return;

        const player = this.players.find(p => p.name === playerName);
        if (!player || !player.alive) return;

        if (this.phase === 'voting_preliminary') {
            // Allow multiple votes
            let playerVotes = this.votes.get(playerName) || [];
            if (playerVotes.includes(target)) {
                playerVotes = playerVotes.filter(t => t !== target); // Toggle off
            } else {
                playerVotes.push(target); // Toggle on
            }
            this.votes.set(playerName, playerVotes);

            // Acknowledge vote
            this.sendToPlayer(playerName, {
                type: 'voteAck',
                targets: playerVotes
            });

        } else if (this.phase === 'voting_final') {
            // Single vote, only for nominees
            if (!this.nominees.includes(target)) return;

            this.votes.set(playerName, target); // Overwrite previous vote
            this.sendToPlayer(playerName, {
                type: 'voteAck',
                targets: [target]
            });
        }
    }

    resolvePreliminaryVotes() {
        const voteCounts = new Map();
        const aliveCount = this.players.filter(p => p.alive).length;
        const threshold = Math.floor(aliveCount / 2) + 1;

        this.votes.forEach((targets, voter) => {
            targets.forEach(target => {
                voteCounts.set(target, (voteCounts.get(target) || 0) + 1);
            });
        });

        this.nominees = [];
        voteCounts.forEach((count, target) => {
            if (count >= threshold) {
                this.nominees.push(target);
            }
        });

        if (this.nominees.length === 0) {
            this.broadcast({
                type: 'voteResult',
                message: 'هیچ کس حد نصاب آرا را نیاورد. مستقیم به شب می‌رویم.'
            });
            setTimeout(() => this.startNightPhase(), 3000);
        } else {
            this.startDefensePhase();
        }
    }

    startDefensePhase() {
        this.phase = 'defense';
        this.broadcast({
            type: 'phaseChange',
            gameState: this.getGameState(),
            message: `نفرات وارد دفاعیه شدند: ${this.nominees.join(', ')}. صحبت کنید.`
        });

        // Defense turns? User said "defend themselves".
        // Let's give each nominee 30 seconds.
        this.defenseQueue = [...this.nominees];
        this.nextDefenseTurn();
    }

    nextDefenseTurn() {
        if (this.defenseQueue.length === 0) {
            this.startFinalVoting();
            return;
        }

        const speaker = this.defenseQueue.shift();
        this.currentSpeaker = speaker;

        this.broadcast({
            type: 'turnChange',
            speaker: this.currentSpeaker,
            duration: 30
        });

        this.turnTimer = setTimeout(() => {
            this.nextDefenseTurn();
        }, 30000);
    }

    startFinalVoting() {
        this.phase = 'voting_final';
        this.currentSpeaker = null;
        clearTimeout(this.turnTimer);
        this.resetVotes();

        this.broadcast({
            type: 'phaseChange',
            gameState: this.getGameState(),
            message: 'رأی‌گیری نهایی. فقط به یک نفر از نامزدها می‌توانید رأی خروج دهید.'
        });

        // 30 seconds for final voting
        setTimeout(() => this.resolveFinalVotes(), 30000);
    }

    resolveFinalVotes() {
        const voteCounts = new Map();
        const aliveCount = this.players.filter(p => p.alive).length;
        const threshold = Math.floor(aliveCount / 2) + 1;

        this.votes.forEach((target, voter) => {
            voteCounts.set(target, (voteCounts.get(target) || 0) + 1);
        });

        let eliminated = null;
        let maxVotes = 0;

        // Check each nominee
        this.nominees.forEach(nominee => {
            const votes = voteCounts.get(nominee) || 0;
            if (votes >= threshold) {
                if (votes > maxVotes) {
                    maxVotes = votes;
                    eliminated = nominee;
                }
            }
        });

        if (eliminated) {
            const eliminatedPlayer = this.players.find(p => p.name === eliminated);
            eliminatedPlayer.alive = false;

            const roleNames = {
                mafia: 'مافیا',
                detective: 'کارآگاه',
                doctor: 'دکتر',
                citizen: 'شهروند'
            };

            this.broadcast({
                type: 'playerDied',
                gameState: this.getGameState(),
                message: `${eliminated} با ${maxVotes} رأی از بازی حذف شد! نقش: ${roleNames[eliminatedPlayer.role]}`
            });
        } else {
            this.broadcast({
                type: 'voteResult',
                message: 'هیچ کس حد نصاب رأی خروج را نیاورد.'
            });
        }

        if (this.checkWinCondition()) return;

        setTimeout(() => this.startNightPhase(), 3000);
    }

    startNightPhase() {
        this.phase = 'night';
        this.resetVotes();
        this.nightActions = {
            mafiaVotes: new Map(),
            detectiveCheck: null,
            doctorSave: null
        };

        this.broadcast({
            type: 'phaseChange',
            gameState: this.getGameState(),
            message: `شب ${this.dayCount} شروع شد. نقش‌های ویژه عمل خود را انجام دهند...`
        });

        setTimeout(() => this.checkNightActionsComplete(), 30000);
    }

    checkNightActionsComplete() {
        const mafias = this.players.filter(p => p.role === 'mafia' && p.alive);
        const detective = this.players.find(p => p.role === 'detective' && p.alive);
        const doctor = this.players.find(p => p.role === 'doctor' && p.alive);

        const mafiaComplete = mafias.length === 0 || this.nightActions.mafiaVotes.size > 0;
        const detectiveComplete = !detective || this.nightActions.detectiveCheck !== null;
        const doctorComplete = !doctor || this.nightActions.doctorSave !== null;

        if (mafiaComplete && detectiveComplete && doctorComplete) {
            this.resolveNightActions();
        }
    }

    handleNightAction(playerName, target, action) {
        // Restrict actions during intro
        if (this.phase === 'introDay' || this.phase === 'introNight') return;

        const player = this.players.find(p => p.name === playerName);
        if (!player || !player.alive) return;

        if (action === 'mafia') {
            this.nightActions.mafiaVotes.set(playerName, target);
            this.checkNightActionsComplete();
        } else if (action === 'detective') {
            this.nightActions.detectiveCheck = target;
            const targetPlayer = this.players.find(p => p.name === target);
            if (targetPlayer) {
                const isMafia = targetPlayer.role === 'mafia';
                this.sendToPlayer(playerName, {
                    type: 'chat',
                    sender: 'سیستم',
                    message: `نتیجه بررسی: ${target} ${isMafia ? '🔴 مافیاست!' : '🟢 مافیا نیست.'}`
                });
            }
            this.checkNightActionsComplete();
        } else if (action === 'doctor') {
            this.nightActions.doctorSave = target;
            this.checkNightActionsComplete();
        }
    }

    resolveNightActions() {
        let mafiaTarget = null;
        if (this.nightActions.mafiaVotes.size > 0) {
            const voteCounts = new Map();
            this.nightActions.mafiaVotes.forEach(target => {
                voteCounts.set(target, (voteCounts.get(target) || 0) + 1);
            });

            let maxVotes = 0;
            voteCounts.forEach((count, target) => {
                if (count > maxVotes) {
                    maxVotes = count;
                    mafiaTarget = target;
                }
            });
        }

        const saved = this.nightActions.doctorSave === mafiaTarget;
        let message = '';

        if (mafiaTarget && !saved) {
            const targetPlayer = this.players.find(p => p.name === mafiaTarget);
            if (targetPlayer) {
                targetPlayer.alive = false;
                message = `${mafiaTarget} در طول شب کشته شد! 💀`;
                this.broadcast({
                    type: 'playerDied',
                    gameState: this.getGameState(),
                    message: message
                });
            }
        } else if (mafiaTarget && saved) {
            message = 'دکتر یک نفر را نجات داد! هیچ کس امشب نمرد.';
            this.broadcast({
                type: 'phaseChange',
                gameState: this.getGameState(),
                message: message
            });
        } else {
            message = 'شب بدون حادثه گذشت.';
            this.broadcast({
                type: 'phaseChange',
                gameState: this.getGameState(),
                message: message
            });
        }

        if (this.checkWinCondition()) return;

        setTimeout(() => this.startDayPhase(), 3000);
    }

    checkWinCondition() {
        const aliveMafia = this.players.filter(p => p.role === 'mafia' && p.alive).length;
        const aliveCitizens = this.players.filter(p => p.role !== 'mafia' && p.alive).length;

        if (aliveMafia === 0) {
            this.broadcast({
                type: 'gameOver',
                winner: 'citizens',
                message: 'همه مافیاها شناسایی و اخراج شدند!',
                gameState: this.getGameState(),
                players: this.players.map(p => ({
                    name: p.name,
                    role: p.role,
                    alive: p.alive
                }))
            });
            return true;
        } else if (aliveMafia >= aliveCitizens) {
            this.broadcast({
                type: 'gameOver',
                winner: 'mafia',
                message: 'مافیا کنترل شهر را در دست گرفت!',
                gameState: this.getGameState(),
                players: this.players.map(p => ({
                    name: p.name,
                    role: p.role,
                    alive: p.alive
                }))
            });
            return true;
        }
        return false;
    }

    resetVotes() {
        this.votes.clear();
        this.players.forEach(player => {
            player.voted = false;
            player.vote = null;
        });
    }

    getGameState() {
        return {
            phase: this.phase,
            dayCount: this.dayCount,
            nominees: this.nominees,
            currentSpeaker: this.currentSpeaker,
            players: this.players.map(p => ({
                name: p.name,
                alive: p.alive
            }))
        };
    }
}

// WebSocket connection handler
wss.on('connection', (ws) => {
    console.log('New client connected');

    // Send room list immediately upon connection
    const roomList = [];
    rooms.forEach((room, name) => {
        if (!room.gameStarted) {
            roomList.push({
                name: name,
                players: room.players.length,
                host: room.host.name
            });
        }
    });
    ws.send(JSON.stringify({
        type: 'roomList',
        rooms: roomList
    }));

    let currentPlayer = null;
    let currentRoom = null;

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);

            switch (data.type) {
                case 'createRoom':
                    if (!rooms.has(data.roomName)) {
                        currentPlayer = new Player(data.playerName, ws);
                        currentRoom = new Room(data.roomName, currentPlayer);
                        rooms.set(data.roomName, currentRoom);

                        ws.send(JSON.stringify({
                            type: 'roomCreated',
                            roomName: data.roomName
                        }));

                        currentRoom.addPlayer(currentPlayer);

                        broadcastRoomList();
                    } else {
                        ws.send(JSON.stringify({
                            type: 'error',
                            message: 'این اتاق از قبل وجود دارد'
                        }));
                    }
                    break;

                case 'joinRoom':
                    const room = rooms.get(data.roomName);
                    if (room && !room.gameStarted) {
                        currentPlayer = new Player(data.playerName, ws);
                        currentRoom = room;
                        currentRoom.addPlayer(currentPlayer);

                        ws.send(JSON.stringify({
                            type: 'roomJoined',
                            roomName: data.roomName,
                            host: currentRoom.host.name,
                            players: currentRoom.players.map(p => ({ name: p.name }))
                        }));

                        broadcastRoomList();
                    } else if (room && room.gameStarted) {
                        ws.send(JSON.stringify({
                            type: 'error',
                            message: 'بازی شروع شده است'
                        }));
                    } else {
                        ws.send(JSON.stringify({
                            type: 'error',
                            message: 'اتاق یافت نشد'
                        }));
                    }
                    break;

                case 'startGame':
                    if (currentRoom && !currentRoom.gameStarted) {
                        if (currentPlayer.name !== currentRoom.host.name) {
                            ws.send(JSON.stringify({
                                type: 'error',
                                message: 'فقط سازنده اتاق می‌تواند بازی را شروع کند'
                            }));
                            return;
                        }

                        if (currentRoom.startGame()) {
                            console.log(`Game started in room: ${currentRoom.name}`);
                            broadcastRoomList();
                        } else {
                            ws.send(JSON.stringify({
                                type: 'error',
                                message: 'حداقل 4 بازیکن نیاز است'
                            }));
                        }
                    }
                    break;

                case 'vote':
                    if (currentRoom && currentRoom.phase.includes('voting')) {
                        currentRoom.handleVote(currentPlayer.name, data.target);
                    }
                    break;

                case 'nightAction':
                    if (currentRoom && currentRoom.phase === 'night') {
                        currentRoom.handleNightAction(currentPlayer.name, data.target, data.action);
                    }
                    break;

                case 'chat':
                    if (currentRoom) {
                        currentRoom.broadcast({
                            type: 'chat',
                            sender: currentPlayer.name,
                            message: data.message
                        });
                    }
                    break;

                case 'leaveRoom':
                    if (currentRoom && currentPlayer) {
                        currentRoom.removePlayer(currentPlayer.name);
                        if (currentRoom.players.length === 0) {
                            rooms.delete(currentRoom.name);
                        }
                        currentRoom = null;
                        currentPlayer = null;
                        broadcastRoomList();
                    }
                    break;

                // Skip Turn
                case 'skipTurn':
                    if (currentRoom && currentPlayer) {
                        // Only allow skipping if it's the player's turn
                        if (currentRoom.currentSpeaker === currentPlayer.name) {
                            console.log(`${currentPlayer.name} skipped their turn`);
                            currentRoom.nextTurn();
                        }
                    }
                    break;

                // WebRTC Signaling
                case 'signal':
                    if (currentRoom) {
                        currentRoom.sendToPlayer(data.target, {
                            type: 'signal',
                            sender: currentPlayer.name,
                            signal: data.signal
                        });
                    }
                    break;
            }
        } catch (error) {
            console.error('Error handling message:', error);
        }
    });

    ws.on('close', () => {
        console.log('Client disconnected');
        if (currentRoom && currentPlayer) {
            currentRoom.removePlayer(currentPlayer.name);
            if (currentRoom.players.length === 0) {
                rooms.delete(currentRoom.name);
            }
            broadcastRoomList();
        }
    });
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`🎭 Mafia game server is running on:`);
    console.log(`   Local:   http://localhost:${PORT}`);
    console.log(`   Network: Check your IP with 'ipconfig' (Windows) or 'ifconfig' (Mac/Linux)`);
    console.log(`   Example: http://YOUR_IP:${PORT}`);
    console.log(`WebSocket server is running on ws://localhost:${PORT}`);
});

function broadcastRoomList() {
    const roomList = [];
    rooms.forEach((room, name) => {
        if (!room.gameStarted) {
            roomList.push({
                name: name,
                players: room.players.length,
                host: room.host.name
            });
        }
    });

    // Broadcast to all connected clients in lobby
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
                type: 'roomList',
                rooms: roomList
            }));
        }
    });
}
