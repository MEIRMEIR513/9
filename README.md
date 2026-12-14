# Cloud Shell Video Viewer

שרת קטן לצפייה בדפדפן בקובצי וידאו שנמצאים בתיקייה בתוך סביבת Azure Cloud Shell.

## הפעלה ב-Azure Cloud Shell

נדרש Node.js 18 ומעלה. אין צורך להתקין חבילות npm.

```bash
git clone https://github.com/MEIRMEIR513/9.git
cd 9
mkdir -p "$HOME/Videos"
# העתק את קובצי הווידאו לתיקייה הזו, או הגדר VIDEO_ROOT לתיקייה שבה הם נמצאים.
npm start
```

לאחר ההפעלה, פתח את פורט **8080** דרך מנגנון ה-Port preview של Azure Cloud Shell.

## התקנת FFmpeg ו-ffprobe ללא sudo

אפשר להתקין גרסה סטטית מקישור הורדה, לתיקיית המשתמש בלבד. ההתקנה אינה דורשת sudo ואינה משנה חבילות מערכת:

```bash
bash ./install-ffmpeg.sh
export PATH="$HOME/.local/bin:$PATH"
```

או באמצעות npm:

```bash
npm run install:ffmpeg
```

המתקין הנוכחי מיועד ל-Linux x86_64/amd64, ומתקין את `ffmpeg` ואת `ffprobe` ב-`$HOME/.local/bin`. כדי לשמור את PATH גם בפתיחות Cloud Shell הבאות, אפשר להוסיף את שורת ה-export ל-`~/.bashrc`.

בדיקת codec של קובץ:

```bash
ffprobe -hide_banner -i "$HOME/Videos/שם-הקובץ.webm"
```

חפש בפלט את השורות `Video:` ו-`Audio:`. אם הפקודה לא נמצאת, ודא שהרצת את שורת ה-export של PATH.

## בחירת תיקיית הסרטונים

ברירת המחדל היא `$HOME/Videos`. אפשר להצביע על כל תיקייה אחרת שהסשן יכול לקרוא:

```bash
VIDEO_ROOT="$HOME/clouddrive/my-videos" PORT=8080 npm start
```

הסריקה כוללת תיקיות משנה. סיומות נתמכות: MP4, M4V, WebM, OGV, MOV, MKV, AVI, MPEG, MPG ו-3GP.

## יכולות

- רשימת סרטונים עם חיפוש לפי שם ונתיב.
- נגן HTML5 מובנה.
- הזרמת קבצים עם HTTP Range, כדי לאפשר seek וקפיצה לנקודה בסרטון בלי להוריד את כולו.
- ללא תלות בחבילות צד שלישי.

## הערות אבטחה חשובות

השרת מאזין על `0.0.0.0` כדי ש-Azure Port Preview יוכל להגיע אליו. אין כרגע אימות משתמשים. לכן:
- הגדר את `VIDEO_ROOT` לתיקיית סרטונים ייעודית בלבד, ולא לכל תיקיית הבית.
- אל תשתף את כתובת ה-Port Preview עם אחרים.
- עצור את השרת כשמסיימים: `Ctrl+C`.
- אין לחשוף את השרת לאינטרנט ציבורי או להשתמש בו לאחסון קבצים רגישים לפני הוספת שכבת אימות והרשאות.

## API

- `GET /api/health` — בדיקת מצב.
- `GET /api/videos` — רשימת קובצי הווידאו בתיקייה.
- `GET /stream?file=relative/path.mp4` — הזרמת וידאו עם תמיכה ב-Range.
