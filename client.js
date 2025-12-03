// WebSocket connection
let ws = null;
let playerName = '';
let roomName = '';
let hostName = '';
let myRole = null;
let myTeammates = []; // Mafia teammates
let selectedVote = null;
let gameState = {};
let localStream = null;
let peers = {}; // Map<playerName, RTCPeerConnection>
let remoteAudios = {}; // Map<playerName, Audio> - to keep audio elements from being garbage collected
let turnTimerInterval = null;

// Initialize WebSocket connection
function initWebSocket() {
    // Use the same host as the web page (works on localhost and network IP)
    const wsUrl = `ws://${window.location.host}`;
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
        console.log('Connected to server');
        addSystemMessage('متصل شدید به سرور');
    };

    ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        handleServerMessage(data);
    };

    ws.onclose = () => {
        console.log('Disconnected from server');
        addSystemMessage('ارتباط با سرور قطع شد');
        setTimeout(() => {
            if (ws.readyState === WebSocket.CLOSED) {
                initWebSocket();
            }
        }, 3000);
    };

    ws.onerror = (error) => {
        console.error('WebSocket error:', error);
    };
}

// Handle messages from server
function handleServerMessage(data) {
    switch (data.type) {
        case 'roomCreated':
            roomName = data.roomName;
            hostName = playerName; // Creator is host
            showScreen('waitingScreen');
            // Initialize with current player
            updateWaitingPlayers([{ name: playerName }]);
            break;

        case 'roomJoined':
            roomName = data.roomName;
            hostName = data.host;
            showScreen('waitingScreen');
            updateWaitingPlayers(data.players);
            break;

        case 'playersUpdate':
            updateWaitingPlayers(data.players);
            break;

        case 'gameStarted':
            gameState = data.gameState;
            myRole = data.role;
            myTeammates = data.teammates || []; // Store Mafia teammates if any
            showScreen('gameScreen');
            updateGameUI();
            showRole();
            addLogEntry(`بازی شروع شد! ${data.gameState.players.length} بازیکن در بازی هستند`, 'night');

            // Initialize voice chat and establish connections to all other players
            initVoiceChat().then(() => {
                // Connect to all other players in a full mesh
                gameState.players.forEach(p => {
                    if (p.name !== playerName) {
                        createPeerConnection(p.name, true);
                    }
                });
            });
            break;

        case 'phaseChange':
            gameState = data.gameState;
            updatePhaseUI();
            addLogEntry(data.message, data.gameState.phase);

            // Mute microphone during night/voting phases
            const mutedPhases = ['night', 'introNight', 'voting_preliminary', 'voting_final', 'defense'];
            if (mutedPhases.includes(data.gameState.phase)) {
                setMicEnabled(false);
                if (turnTimerInterval) clearInterval(turnTimerInterval);
                const timerDisplay = document.getElementById('turnTimer');
                const speakerDisplay = document.getElementById('currentSpeaker');
                if (timerDisplay) timerDisplay.textContent = '--';
                if (speakerDisplay) speakerDisplay.textContent = 'نوبت صحبت: --';
            }
            break;

        case 'playerDied':
            gameState = data.gameState;
            updatePlayersList();
            addLogEntry(data.message, 'death');
            addSystemMessage(data.message);
            break;

        case 'voteResult':
            addLogEntry(data.message, 'vote');
            addSystemMessage(data.message);
            break;

        case 'gameOver':
            gameState = data.gameState;
            showGameOver(data.winner, data.message, data.players);
            break;

        case 'chat':
            if (data.sender === 'سیستم') {
                addSystemMessage(data.message);
            } else {
                addChatMessage(data.sender, data.message);
            }
            break;

        case 'roomList':
            updateRoomList(data.rooms);
            break;

        case 'voteAck':
            // Visual feedback for votes
            updateVoteSelection(data.targets);
            break;

        case 'turnChange':
            handleTurnChange(data.speaker, data.duration);
            break;

        case 'signal':
            handleSignal(data.sender, data.signal);
            break;

        case 'error':
            alert(data.message);
            break;
    }
}

// Update room list display
function updateRoomList(rooms) {
    const list = document.getElementById('availableRoomsList');

    if (rooms.length === 0) {
        list.innerHTML = '<p class="text-muted" style="font-size: 0.9rem;">هیچ اتاقی یافت نشد.</p>';
        return;
    }

    list.innerHTML = rooms.map(room => `
        <div class="room-item" onclick="selectRoom('${room.name}')">
            <div class="room-item-name">🏠 ${room.name}</div>
            <div class="room-item-info">
                👤 ${room.players} نفر | میزبان: ${room.host}
            </div>
        </div>
    `).join('');
}

// Select room from list
function selectRoom(name) {
    document.getElementById('joinRoomName').value = name;
    // Highlight effect
    const input = document.getElementById('joinRoomName');
    input.style.borderColor = 'var(--accent-blue)';
    setTimeout(() => {
        input.style.borderColor = '';
    }, 1000);
}

// Create room
function createRoom() {
    const roomNameInput = document.getElementById('createRoomName').value.trim();
    const playerNameInput = document.getElementById('createPlayerName').value.trim();

    if (!roomNameInput || !playerNameInput) {
        alert('لطفاً نام اتاق و نام خود را وارد کنید');
        return;
    }

    playerName = playerNameInput;

    if (!ws || ws.readyState !== WebSocket.OPEN) {
        initWebSocket();
        setTimeout(() => {
            ws.send(JSON.stringify({
                type: 'createRoom',
                roomName: roomNameInput,
                playerName: playerName
            }));
        }, 500);
    } else {
        ws.send(JSON.stringify({
            type: 'createRoom',
            roomName: roomNameInput,
            playerName: playerName
        }));
    }
}

// Join room
function joinRoom() {
    const roomNameInput = document.getElementById('joinRoomName').value.trim();
    const playerNameInput = document.getElementById('joinPlayerName').value.trim();

    if (!roomNameInput || !playerNameInput) {
        alert('لطفاً نام اتاق و نام خود را وارد کنید');
        return;
    }

    playerName = playerNameInput;
    roomName = roomNameInput;

    if (!ws || ws.readyState !== WebSocket.OPEN) {
        initWebSocket();
        setTimeout(() => {
            ws.send(JSON.stringify({
                type: 'joinRoom',
                roomName: roomName,
                playerName: playerName
            }));
        }, 500);
    } else {
        ws.send(JSON.stringify({
            type: 'joinRoom',
            roomName: roomName,
            playerName: playerName
        }));
    }
}

// Leave room
function leaveRoom() {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            type: 'leaveRoom'
        }));
    }
    showScreen('lobbyScreen');
}

// Start game
function startGame() {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            type: 'startGame'
        }));
    }
}

// Update waiting players list
function updateWaitingPlayers(players) {
    const list = document.getElementById('waitingPlayersList');
    list.innerHTML = players.map(p => `
        <div class="player-card ${p.name === playerName ? 'you' : ''}">
            <div class="player-name">👤 ${p.name}</div>
        </div>
    `).join('');

    const startBtn = document.getElementById('startGameBtn');
    if (playerName === hostName) {
        startBtn.style.display = 'block';
        startBtn.disabled = players.length < 4;
    } else {
        startBtn.style.display = 'none';
    }
}

// Show role
function showRole() {
    const roleCard = document.getElementById('roleCard');
    const roleName = document.getElementById('roleName');
    const roleDescription = document.getElementById('roleDescription');

    const roleInfo = {
        mafia: {
            name: '🔪 مافیا',
            description: 'شما یک مافیا هستید! هر شب یک شهروند را حذف کنید و در روز خود را پنهان نگه دارید.',
            class: 'mafia'
        },
        detective: {
            name: '🕵️ کارآگاه',
            description: 'شما کارآگاه هستید! هر شب می‌توانید یک نفر را بررسی کنید و نقش او را بفهمید.',
            class: 'detective'
        },
        doctor: {
            name: '⚕️ دکتر',
            description: 'شما دکتر هستید! هر شب می‌توانید یک نفر را نجات دهید (حتی خودتان).',
            class: 'doctor'
        },
        citizen: {
            name: '👨‍💼 شهروند',
            description: 'شما یک شهروند معمولی هستید. در روز رأی دهید و مافیاها را پیدا کنید!',
            class: 'citizen'
        }
    };

    const info = roleInfo[myRole];
    roleName.textContent = info.name;
    roleDescription.textContent = info.description;
    roleCard.className = `role-card ${info.class}`;
}

// Update game UI
function updateGameUI() {
    updatePlayersList();
    updatePhaseUI();
}

// Update players list
function updatePlayersList() {
    const list = document.getElementById('playersList');
    list.innerHTML = gameState.players.map(p => {
        const isMafiaTeammate = myRole === 'mafia' && myTeammates.includes(p.name);
        const mafiaIndicator = isMafiaTeammate ? ' 🔴' : '';
        const youTag = p.name === playerName ? ' (شما)' : '';

        return `
            <div class="player-card ${p.alive ? '' : 'dead'} ${p.name === playerName ? 'you' : ''} ${isMafiaTeammate ? 'mafia-teammate' : ''}">
                <div class="player-name">${p.alive ? '✅' : '💀'} ${p.name}${mafiaIndicator}${youTag}</div>
                <div class="player-status">${p.alive ? 'زنده' : 'مرده'}</div>
            </div>
        `;
    }).join('');
}

// Update phase UI
function updatePhaseUI() {
    const phaseIndicator = document.getElementById('phaseIndicator');
    const phaseName = document.getElementById('phaseName');
    const votingArea = document.getElementById('votingArea');
    const nightActions = document.getElementById('nightActions');
    const confirmVoteBtn = document.getElementById('confirmVoteBtn');

    // Reset visibility
    votingArea.classList.add('hidden');
    nightActions.classList.add('hidden');
    phaseIndicator.className = 'phase-indicator';

    switch (gameState.phase) {
        case 'introDay':
            phaseName.textContent = '☀️ روز معارفه';
            break;
        case 'introNight':
            phaseIndicator.className = 'phase-indicator night';
            phaseName.textContent = '🌙 شب معارفه';
            break;
        case 'day':
            phaseName.textContent = `☀️ روز ${gameState.dayCount}`;
            break;
        case 'voting_preliminary':
            phaseName.textContent = '🗳️ رأی‌گیری اولیه';
            votingArea.classList.remove('hidden');
            confirmVoteBtn.textContent = 'ثبت رأی';
            updateVoteButtons(true); // true for multiple selection
            break;
        case 'defense':
            phaseName.textContent = '🗣️ دفاعیه';
            break;
        case 'voting_final':
            phaseName.textContent = '🗳️ رأی‌گیری نهایی';
            votingArea.classList.remove('hidden');
            confirmVoteBtn.textContent = 'رأی خروج';
            updateVoteButtons(false); // false for single selection
            break;
        case 'night':
            phaseIndicator.className = 'phase-indicator night';
            phaseName.textContent = `🌙 شب ${gameState.dayCount}`;

            if (myRole === 'mafia' || myRole === 'detective' || myRole === 'doctor') {
                nightActions.classList.remove('hidden');
                updateNightActionButtons();
            }
            break;
    }
}

// Update vote buttons
function updateVoteButtons(allowMultiple) {
    const voteButtons = document.getElementById('voteButtons');
    let candidates = gameState.players.filter(p => p.alive && p.name !== playerName);

    if (gameState.phase === 'voting_final' && gameState.nominees) {
        candidates = candidates.filter(p => gameState.nominees.includes(p.name));
    }

    voteButtons.innerHTML = candidates.map(p => `
        <button class="vote-btn" onclick="selectVote('${p.name}')" data-player="${p.name}">
            ${p.name}
        </button>
    `).join('');

    // Reset selection state
    selectedVote = allowMultiple ? [] : null;
    document.getElementById('confirmVoteBtn').disabled = true;
}

function updateVoteSelection(targets) {
    document.querySelectorAll('#voteButtons .vote-btn').forEach(btn => {
        const player = btn.getAttribute('data-player');
        if (targets.includes(player)) {
            btn.classList.add('selected');
        } else {
            btn.classList.remove('selected');
        }
    });
}

// Update night action buttons
function updateNightActionButtons() {
    const nightActionButtons = document.getElementById('nightActionButtons');
    const nightActionTitle = document.getElementById('nightActionTitle');
    const nightActionInstruction = document.getElementById('nightActionInstruction');

    let alivePlayers = gameState.players.filter(p => p.alive);

    if (myRole === 'mafia') {
        nightActionTitle.textContent = '🔪 انتخاب قربانی';
        nightActionInstruction.textContent = 'یک شهروند را برای حذف انتخاب کنید';
        alivePlayers = alivePlayers.filter(p => p.name !== playerName);
    } else if (myRole === 'detective') {
        nightActionTitle.textContent = '🕵️ بررسی بازیکن';
        nightActionInstruction.textContent = 'یک بازیکن را برای بررسی انتخاب کنید';
        alivePlayers = alivePlayers.filter(p => p.name !== playerName);
    } else if (myRole === 'doctor') {
        nightActionTitle.textContent = '⚕️ نجات بازیکن';
        nightActionInstruction.textContent = 'یک بازیکن را برای نجات انتخاب کنید';
    }

    nightActionButtons.innerHTML = alivePlayers.map(p => `
        <button class="vote-btn" onclick="selectNightAction('${p.name}')">
            ${p.name}
        </button>
    `).join('');

    selectedVote = null;
    document.getElementById('confirmActionBtn').disabled = true;
}

// Select vote
function selectVote(playerName) {
    if (gameState.phase === 'voting_preliminary') {
        // Multiple selection handled by server response (voteAck)
        // But we trigger the vote immediately to toggle it
        ws.send(JSON.stringify({
            type: 'vote',
            target: playerName
        }));
    } else {
        // Single selection
        selectedVote = playerName;
        document.querySelectorAll('#voteButtons .vote-btn').forEach(btn => {
            btn.classList.remove('selected');
        });
        event.target.classList.add('selected');
        document.getElementById('confirmVoteBtn').disabled = false;
    }
}

// Select night action
function selectNightAction(playerName) {
    selectedVote = playerName;

    document.querySelectorAll('#nightActionButtons .vote-btn').forEach(btn => {
        btn.classList.remove('selected');
    });

    event.target.classList.add('selected');
    document.getElementById('confirmActionBtn').disabled = false;
}

// Confirm vote
function confirmVote() {
    if (gameState.phase === 'voting_preliminary') {
        // Votes are sent immediately in preliminary
        return;
    }

    if (!selectedVote || !ws || ws.readyState !== WebSocket.OPEN) return;

    ws.send(JSON.stringify({
        type: 'vote',
        target: selectedVote
    }));

    document.getElementById('confirmVoteBtn').disabled = true;
    addLogEntry(`شما به ${selectedVote} رأی دادید`, 'vote');
}

// Confirm night action
function confirmNightAction() {
    if (!selectedVote || !ws || ws.readyState !== WebSocket.OPEN) return;

    ws.send(JSON.stringify({
        type: 'nightAction',
        target: selectedVote,
        action: myRole
    }));

    document.getElementById('confirmActionBtn').disabled = true;

    if (myRole === 'mafia') {
        addLogEntry(`شما ${selectedVote} را هدف قرار دادید`, 'night');
    } else if (myRole === 'detective') {
        addLogEntry(`شما ${selectedVote} را بررسی کردید`, 'night');
    } else if (myRole === 'doctor') {
        addLogEntry(`شما ${selectedVote} را نجات دادید`, 'night');
    }
}

// Send chat message
function sendMessage() {
    const input = document.getElementById('chatInput');
    const message = input.value.trim();

    if (!message || !ws || ws.readyState !== WebSocket.OPEN) return;

    ws.send(JSON.stringify({
        type: 'chat',
        message: message
    }));

    input.value = '';
}

// Add chat message
function addChatMessage(sender, message) {
    const chatMessages = document.getElementById('chatMessages');
    const messageDiv = document.createElement('div');
    messageDiv.className = 'chat-message';
    messageDiv.innerHTML = `
        <div class="chat-sender">${sender}</div>
        <div class="chat-text">${message}</div>
    `;
    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Add system message
function addSystemMessage(message) {
    const chatMessages = document.getElementById('chatMessages');
    const messageDiv = document.createElement('div');
    messageDiv.className = 'chat-message system';
    messageDiv.innerHTML = `
        <div class="chat-text">📢 ${message}</div>
    `;
    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Add log entry
function addLogEntry(message, type = '') {
    const gameLog = document.getElementById('gameLog');
    const entry = document.createElement('div');
    entry.className = `log-entry ${type}`;
    entry.textContent = message;
    gameLog.insertBefore(entry, gameLog.firstChild);
}

// Show game over
function showGameOver(winner, message, players) {
    showScreen('gameOverScreen');

    const winnerText = document.getElementById('winnerText');
    const gameOverMessage = document.getElementById('gameOverMessage');
    const finalRoles = document.getElementById('finalRoles');

    if (winner === 'citizens') {
        winnerText.textContent = '🎉 برنده: شهروندان';
    } else {
        winnerText.textContent = '🔪 برنده: مافیا';
    }

    gameOverMessage.textContent = message;

    finalRoles.innerHTML = players.map(p => {
        const roleIcons = {
            mafia: '🔪',
            detective: '🕵️',
            doctor: '⚕️',
            citizen: '👨‍💼'
        };

        const roleNames = {
            mafia: 'مافیا',
            detective: 'کارآگاه',
            doctor: 'دکتر',
            citizen: 'شهروند'
        };

        return `
            <div class="player-card">
                <div class="player-name">${roleIcons[p.role]} ${p.name}</div>
                <div class="player-status">${roleNames[p.role]} - ${p.alive ? 'زنده' : 'مرده'}</div>
            </div>
        `;
    }).join('');
}

// Back to lobby
function backToLobby() {
    showScreen('lobbyScreen');
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
    }
    setTimeout(initWebSocket, 500);
}

// Show screen
function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.remove('active');
    });
    document.getElementById(screenId).classList.add('active');
}

// Initialize
window.onload = () => {
    initWebSocket();
};
// --- Voice Chat & Turn Management ---

async function initVoiceChat() {
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        console.log('Microphone access granted');
        // Mute initially until turn
        setMicEnabled(false);
    } catch (err) {
        console.error('Error accessing microphone:', err);
        addSystemMessage('خطا در دسترسی به میکروفون. امکان صحبت وجود ندارد.');
    }
}

function setMicEnabled(enabled) {
    if (localStream) {
        localStream.getAudioTracks().forEach(track => track.enabled = enabled);
        const micIcon = document.getElementById('micIcon');
        if (micIcon) micIcon.textContent = enabled ? '🎤' : '🔇';
    }
}

function handleTurnChange(speaker, duration) {
    const timerDisplay = document.getElementById('turnTimer');
    const speakerDisplay = document.getElementById('currentSpeaker');

    if (speakerDisplay) {
        if (speaker) {
            speakerDisplay.textContent = `نوبت صحبت: ${speaker}`;
        } else {
            speakerDisplay.textContent = 'نوبت صحبت: آزاد/سکوت';
        }
    }

    // Manage Mic and Skip Button
    const skipBtn = document.getElementById('skipTurnBtn');
    if (speaker === playerName) {
        setMicEnabled(true);
        addSystemMessage('نوبت شماست! صحبت کنید.');
        if (skipBtn) skipBtn.style.display = 'block'; // Show skip button
    } else {
        setMicEnabled(false);
        if (skipBtn) skipBtn.style.display = 'none'; // Hide skip button
    }

    // Timer
    let timeLeft = duration;
    if (timerDisplay) timerDisplay.textContent = timeLeft;

    if (turnTimerInterval) clearInterval(turnTimerInterval);
    if (duration > 0) {
        turnTimerInterval = setInterval(() => {
            timeLeft--;
            if (timerDisplay) timerDisplay.textContent = timeLeft;
            if (timeLeft <= 0) clearInterval(turnTimerInterval);
        }, 1000);
    }
}

// Skip turn function
function skipTurn() {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            type: 'skipTurn'
        }));
        addSystemMessage('شما نوبت خود را پایان دادید.');
    }
}

// ... (WebRTC functions remain the same) ...

// Initialize Voice Chat when game starts
function startGame() {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            type: 'startGame'
        }));
        initVoiceChat(); // Request mic access when starting
    }
}

function createPeerConnection(targetPlayer, initiator) {
    if (peers[targetPlayer]) return; // Already connected

    const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });

    peers[targetPlayer] = pc;

    if (localStream) {
        localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    }

    pc.onicecandidate = (event) => {
        if (event.candidate) {
            ws.send(JSON.stringify({
                type: 'signal',
                target: targetPlayer,
                signal: { type: 'candidate', candidate: event.candidate }
            }));
        }
    };


    pc.ontrack = (event) => {
        console.log(`Received remote audio track from ${targetPlayer}`);
        const remoteAudio = new Audio();
        remoteAudio.srcObject = event.streams[0];
        remoteAudio.autoplay = true;
        remoteAudio.play().catch(err => console.error('Error playing remote audio:', err));

        // Store to prevent garbage collection
        remoteAudios[targetPlayer] = remoteAudio;
    };

    if (initiator) {
        pc.createOffer().then(offer => {
            pc.setLocalDescription(offer);
            ws.send(JSON.stringify({
                type: 'signal',
                target: targetPlayer,
                signal: { type: 'offer', offer: offer }
            }));
        });
    }
}

function handleSignal(sender, signal) {
    if (!peers[sender]) {
        createPeerConnection(sender, false);
    }
    const pc = peers[sender];

    if (signal.type === 'offer') {
        pc.setRemoteDescription(new RTCSessionDescription(signal.offer))
            .then(() => pc.createAnswer())
            .then(answer => {
                pc.setLocalDescription(answer);
                ws.send(JSON.stringify({
                    type: 'signal',
                    target: sender,
                    signal: { type: 'answer', answer: answer }
                }));
            });
    } else if (signal.type === 'answer') {
        pc.setRemoteDescription(new RTCSessionDescription(signal.answer));
    } else if (signal.type === 'candidate') {
        pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
    }
}


