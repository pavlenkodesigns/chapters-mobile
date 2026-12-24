// Після створення Worker вкажіть його публічну адресу без слеша в кінці.
// Адреса Worker не є секретом; токен бота сюди не додавайте.
window.CHAPTERS_CONFIG = {
  gateway: 'https://chapters-gateway.alexandr-pavlenko-work.workers.dev',
  googleWebClientId: '869001919672-75duli3u0ppvmr5our9cpgqd7nnbt2s8.apps.googleusercontent.com',
  googleClientId: '869001919672-75duli3u0ppvmr5our9cpgqd7nnbt2s8.apps.googleusercontent.com',
  googleRedirectUri: '',
  // Ключ Google для розділів за посиланням (c.html): лише читає файли Google Drive, відкриті «усім, у кого є посилання»,
  // і працює тільки з сайту Chapters. Такий ключ і має бути на сайті. Поки порожній — «Поділитися» дає лише файл розділу
  googleApiKey: 'AIzaSyDR71tey4bfbEWZjaDzd-Sj3GWsH8FIv1I',
  // Адреса розділу за посиланням, для якої месенджери показують назву, дати й обкладинку (помічник functions/c на Cloudflare Pages),
  // разом із «/c/» у кінці. Порожня — посилання ведуть на сторінку c.html цього сайту, і превʼю в них немає
  linkBase: 'https://my-chapters.pages.dev/c/'
};