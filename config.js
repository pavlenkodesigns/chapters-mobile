// Після створення Worker вкажіть його публічну адресу без слеша в кінці.
// Адреса Worker не є секретом; токен бота сюди не додавайте.
window.CHAPTERS_CONFIG = {
  gateway: 'https://chapters-gateway.rozdily.workers.dev',
  googleWebClientId: '869001919672-75duli3u0ppvmr5our9cpgqd7nnbt2s8.apps.googleusercontent.com',
  googleClientId: '869001919672-75duli3u0ppvmr5our9cpgqd7nnbt2s8.apps.googleusercontent.com',
  googleRedirectUri: '',
  // Хто складає архів по днях там, де програми на комп’ютері немає: true — сам застосунок (keeper.js, увімкнено у 2.18.1); false — записи
  // просто чекають у Google Drive, як було раніше. Уже розкладені дні застосунок показує в обох випадках
  keeper: true,
  // Куди пише людина («Написати нам» у Налаштуваннях): пошта (mailto:…) або адреса в Telegram. Порожнє — кнопки немає (2.29.0)
  support: 'mailto:rozdily.work@gmail.com',
  // Ключ Google для розділів за посиланням: лише читає файли Google Drive, відкриті «усім, у кого є посилання».
  // З 2.14.0 ним користується тільки помічник посилань (functions/), сторінка читача його не знає. Коли ключ перенесемо в
  // налаштування Cloudflare (GOOGLE_KEY), цей рядок звідси зникне
  googleApiKey: 'AIzaSyDR71tey4bfbEWZjaDzd-Sj3GWsH8FIv1I',
  // Адреса помічника посилань, з «/» у кінці: він віддає сторінку розділу (/r/<код>), її превʼю для месенджерів і файли розділу,
  // а замість номерів файлів Google Drive дає коди (2.14.0). Порожня — «Поділитися» дає лише файл розділу.
  // Тут посередник на workers.dev: він передає все проєкту my-chapters.pages.dev, бо Vodafone адреси pages.dev не пропускає (2.12.2).
  // Тимчасово, до власного домену. Уже надіслані посилання працюють і далі
  linkBase: 'https://my.rozdily.workers.dev/'
};
// Тестова версія (2.29.0) — ті самі файли за адресою https://test.rozdily.workers.dev/. Усе нове спершу з’являється там, а до людей іде
// лише після перевірки. У неї своя папка в Google Drive, свої посилання, свій значок і позначка біля логотипа (functions/index.js, app.js).
// Основна версія цих рядків не виконує
if (/^test\./.test(location.hostname)) Object.assign(window.CHAPTERS_CONFIG, { test: true, rootName: 'Rozdily тест', linkBase: location.origin + '/' });