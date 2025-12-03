# 🎭 بازی مافیا آنلاین | Online Mafia Game

<div dir="rtl">

یک بازی مافیای آنلاین با قابلیت **چت صوتی WebRTC** که بازیکنان می‌توانند به صورت زنده با هم بازی کنند.

</div>

An online multiplayer Mafia game with **WebRTC voice chat** where players can play together in real-time.

---

## 🎮 ویژگی‌ها | Features

- ✅ **بازی آنلاین چند نفره** با WebSocket
- ✅ **چت صوتی WebRTC** - صحبت مستقیم با بازیکنان
- ✅ **نوبت‌دهی هوشمند** با تایمر 60 ثانیه
- ✅ **4 نقش**: مافیا، کارآگاه، دکتر، شهروند
- ✅ **سیستم رأی‌گیری** دو مرحله‌ای (اولیه + نهایی)
- ✅ **مرحله دفاعیه** برای نامزدها
- ✅ **عملیات شبانه** برای نقش‌های ویژه  
- ✅ **شناسایی تیمی برای مافیا**
- ✅ **دکمه Skip Turn** برای پایان سریع‌تر نوبت
- ✅ **UI مدرن** با طراحی Glassmorphism
- ✅ **پشتیبانی کامل از فارسی** (RTL)

---

## 🚀 نصب و اجرا | Quick Start

### پیش‌نیازها | Prerequisites
- Node.js v14+
- npm یا yarn
- مرورگر مدرن با پشتیبانی WebRTC

### راه‌اندازی | Setup

```bash
# Clone repository
git clone https://github.com/YOUR_USERNAME/mafia-game.git
cd mafia-game

# Install dependencies
npm install

# Start server
npm start
```

بازی روی `http://localhost:8080` اجرا می‌شود.

---

## 🎯 نحوه بازی | How to Play

### شروع بازی

1. **ساخت اتاق**: نام اتاق و نام بازیکن را وارد کنید
2. **پیوستن**: حداقل 4 بازیکن نیاز است
3. **اجازه میکروفون**: برای Voice Chat
4. **شروع**: فقط میزبان می‌تواند بازی را شروع کند

### فازهای بازی

#### 🌅 روز معارفه (Intro Day)
- هر بازیکن 60 ثانیه برای معرفی
- دکمه "پایان نوبت" برای Skip کردن
- مافیاها همدیگر را می‌بینند (🔴)

#### 🌙 شب معارفه (Intro Night)  
- مافیاها همدیگر را می‌شناسند
- آمادگی برای بازی اصلی

#### ☀️ روز (Day)
- صحبت و بحث (60 ثانیه/نفر)
- رأی‌گیری اولیه (چند نفر)
- دفاعیه نامزدها (30 ثانیه/نفر)
- رأی نهایی (یک نفر)

#### 🌑 شب (Night)
- مافیا: انتخاب قربانی
- کارآگاه: بررسی یک نفر
- دکتر: نجات یک نفر

### برد و باخت

- **شهروندان برنده**: همه مافیاها اخراج شوند
- **مافیا برنده**: تعداد مافیا ≥ تعداد شهروندان

---

## 📱 اتصال از دستگاه‌های دیگر

برای بازی با دوستان در شبکه محلی:

```
روی کامپیوتر اصلی: http://localhost:8080
روی دستگاه‌های دیگر: http://YOUR_IP:8080
```

جایگزینی `YOUR_IP` با آدرس IP کامپیوتری که سرور روی آن اجرا می‌شود.

**Windows**: `ipconfig` در CMD  
**Mac/Linux**: `ifconfig` در Terminal

---

## 🛠️ فناوری‌ها | Tech Stack

| Component | Technology |
|-----------|-----------|
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Backend | Node.js, WebSocket (ws) |
| Voice | WebRTC (Mesh Network) |
| Styling | Custom CSS, Glassmorphism |
| Real-time | WebSocket for game state + WebRTC for audio |

---

## 📦 استقرار | Deployment

### Recommended: Render.com

1. Push به GitHub
2. Connect repository به Render
3. Deploy as Web Service
4. Environment: Node, Start: `npm start`

برای راهنمای کامل: [DEPLOYMENT.md](./DEPLOYMENT.md)

---

## 🎨 Screenshots

> بازی شامل:
> - Lobby با لیست اتاق‌ها
> - اتاق انتظار
> - صفحه بازی با Player List، Chat، Voting
> - نمایش نقش و Timer
> - پایان بازی با نتایج

---

## 🤝 مشارکت | Contributing

1. Fork the project
2. Create feature branch (`git checkout -b feature/amazing`)  
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing`)
5. Open Pull Request

---

## 📄 License

MIT License - آزاد برای استفاده شخصی و تجاری

---

## 🙏 تشکر | Acknowledgments

- WebRTC for voice communication
- WebSocket for real-time game state
- All Mafia game enthusiasts!

---

**ساخته شده با ❤️ برای طرفداران بازی مافیا**  
**Made with ❤️ for Mafia Game Enthusiasts**
