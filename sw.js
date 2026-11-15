/**
 * CEPRODENT - Service Worker "de retiro".
 * La aplicación no usa Service Worker. Este archivo se limita a borrar cachés
 * y desregistrarse en navegadores que hubieran instalado una versión anterior,
 * para que nunca se sirva JavaScript desactualizado.
 */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.map(key => caches.delete(key))))
            .then(() => self.registration.unregister())
            .then(() => self.clients.matchAll())
            .then(clients => clients.forEach(client => client.navigate(client.url)))
    );
});
