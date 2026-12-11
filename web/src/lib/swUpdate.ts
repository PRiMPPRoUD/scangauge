interface ServiceWorkerContainerLike {
  controller: unknown;
  addEventListener: (type: string, listener: () => void) => void;
}

/**
 * Reload the page once when a newly deployed service worker takes control.
 *
 * The generated service worker uses skipWaiting + clientsClaim, so an
 * updated build activates immediately — but a page that is already open
 * (typical for an installed PWA resumed from recents) keeps running the
 * old JavaScript in memory forever unless it reloads. Listening for
 * `controllerchange` closes that gap. On a first-ever load there is no
 * previous controller, so we stay put.
 */
export function reloadOnControllerChange(
  container: ServiceWorkerContainerLike | undefined = navigator.serviceWorker,
  reload: () => void = () => window.location.reload(),
): void {
  if (!container || !container.controller) return;
  let reloading = false;
  container.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    reload();
  });
}
