/* The cafes page cannot draw its first card until /public/cafes answers, so the
   request starts here, with the HTML, in parallel with the app bundle. A plain
   file rather than an inline script, so the page keeps a strict script-src. */
(function () {
  if (location.pathname !== '/cafes') return;
  try {
    window.__sahlBoot = window.__sahlBoot || {};
    window.__sahlBoot.cafes = fetch('/api/v1/public/cafes', {
      credentials: 'include',
      headers: { accept: 'application/json' },
    }).then(function (response) {
      return response.json().then(function (body) {
        if (!response.ok || !body || body.ok === false) throw new Error('boot request failed');
        return body.data;
      });
    });
  } catch (error) {
    /* Nothing to do: the page falls back to its own request. */
  }
})();
