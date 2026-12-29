/* Google Analytics, and one advert if ADS is filled in, only on the live site and only after a visitor says yes. Nothing is loaded from
   Google and no cookie is set before that. Places and coordinates are never sent: a page about a place (/near/…, /on/…)
   is counted as "A town page" or "A mountain page", without saying which. */
(() => {
  const ID = 'G-0C74CC9GXD', HOST = 'snowbyme.neonpyro.co.uk';
  // Google AdSense: the account ('ca-pub-…') and the advert unit's number. While either is empty there are no adverts.
  const ADS = { client: '', slot: '' }, ads = !!(ADS.client && ADS.slot);
  // a yes to counting visits is not a yes to adverts, so everyone is asked again once adverts are on
  const KEY = ads ? 'snow-cookies-ads' : 'snow-cookies';
  if (location.hostname !== HOST) return;
  const $ = id => document.getElementById(id), bar = $('cookies');
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const send = (...a) => { if (window.gtag) window.gtag(...a); };
  const about = /^\/(near|on)\//.exec(location.pathname);
  const page = about && { page_location: `${location.origin}/${about[1]}${location.search}`, page_title: about[1] === 'on' ? 'A mountain page' : 'A town page' };
  let on = false;

  function begin() {
    if (on) return;
    on = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    // the cookie stays on this address, apart from the main site's
    // Google's script ignores another address and title given to 'config' (seen in what it sent), so they are set for everything first
    if (page) gtag('set', page);
    gtag('config', ID, { cookie_domain: HOST, allow_google_signals: false, allow_ad_personalization_signals: false, send_page_view: !page });
    if (page) gtag('event', 'page_view', page);
    const s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.append(s);
    if (ads && $('advert')) advert();
  }
  /* Not based on the visitor's interests: Google's rules ask for its own consent message before personalised adverts */
  function advert() {
    const box = $('advert'), ins = document.createElement('ins'), s = document.createElement('script');
    (window.adsbygoogle = window.adsbygoogle || []).requestNonPersonalizedAds = 1;
    ins.className = 'adsbygoogle';
    Object.assign(ins.dataset, { adClient: ADS.client, adSlot: ADS.slot, adFormat: 'rectangle', fullWidthResponsive: 'false' });
    box.append(ins); box.hidden = false;
    s.async = true; s.crossOrigin = 'anonymous';
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + ADS.client;
    s.onerror = () => { box.hidden = true; };          // blocked: leave no empty space
    document.head.append(s);
    window.adsbygoogle.push({});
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
    if (yes) { window['ga-disable-' + ID] = false; begin(); } else { const had = ads && on; stop(); if (had) location.reload(); }
  }

  if (ads) {
    $('cookies-ask').textContent = 'Can we use Google cookies to count visits and show an advert? It isn’t based on your interests, and the place you search for is never sent. ';
    if ($('privacy-ads')) { $('privacy-ads').hidden = false; $('privacy-noads').hidden = true; }
  }
  $('cookies-yes').onclick = () => choose(true);
  $('cookies-no').onclick = () => choose(false);
  const change = $('cookies-change');                  // only on the main page, which the others link to
  if (change) { change.hidden = false; change.onclick = () => { bar.hidden = false; $('cookies-no').focus(); }; }
  if (saved() === 'yes') begin(); else if (saved() !== 'no') bar.hidden = false;

  // which parts get used, never where
  document.addEventListener('click', e => {
    const tab = e.target.closest('#views [data-v]');
    if (tab) send('event', 'choose_section', { section: { ground: 'on_the_ground', falling: 'snowing_now', ahead: 'forecast' }[tab.dataset.v] });
    else if (e.target.closest('#locate')) send('event', 'use_my_location');
    else if (e.target.closest('#drivelink')) send('event', 'open_route');
  });
})();
