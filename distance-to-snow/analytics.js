/* Google Analytics, only on the live site and only after a visitor says yes. Nothing is loaded from
   Google and no cookie is set before that. Places and coordinates are never sent. */
(() => {
  const ID = 'G-0C74CC9GXD', HOST = 'snowbyme.neonpyro.co.uk', KEY = 'snow-cookies';
  if (location.hostname !== HOST) return;
  const $ = id => document.getElementById(id), bar = $('cookies');
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const send = (...a) => { if (window.gtag) window.gtag(...a); };
  let on = false;

  function begin() {
    if (on) return;
    on = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    // the cookie stays on this address, apart from the main site's
    gtag('config', ID, { cookie_domain: HOST, allow_google_signals: false, allow_ad_personalization_signals: false });
    const s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.append(s);
  }
  function stop() {
    window['ga-disable-' + ID] = true;
    for (const c of document.cookie.split('; ')) {
      const name = c.split('=')[0];
      // only this site's own cookies: a shared one on the parent address is left alone
      if (name === '_ga' || name.startsWith('_ga_')) document.cookie = `${name}=; Max-Age=0; path=/; domain=${HOST}`;
    }
  }
  function choose(yes) {
    try { localStorage.setItem(KEY, yes ? 'yes' : 'no'); } catch { /* private mode: asked again next time */ }
    bar.hidden = true;
    if (yes) { window['ga-disable-' + ID] = false; begin(); } else stop();
  }

  $('cookies-yes').onclick = () => choose(true);
  $('cookies-no').onclick = () => choose(false);
  $('cookies-change').hidden = false;
  $('cookies-change').onclick = () => { bar.hidden = false; $('cookies-no').focus(); };
  if (saved() === 'yes') begin(); else if (saved() !== 'no') bar.hidden = false;

  // which parts get used, never where
  document.addEventListener('click', e => {
    const tab = e.target.closest('#views [data-v]');
    if (tab) send('event', 'choose_section', { section: { ground: 'on_the_ground', falling: 'snowing_now', ahead: 'forecast' }[tab.dataset.v] });
    else if (e.target.closest('#locate')) send('event', 'use_my_location');
    else if (e.target.closest('#drivelink')) send('event', 'open_route');
  });
})();
