// Only for reminders: phones show a page's notification through this. It keeps no files and never touches a request.
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.matchAll({ type: 'window' }).then(L => L[0] ? L[0].focus() : clients.openWindow('./'))); });
