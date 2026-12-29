/* One Google advert, not in use: no page loads this. To bring it back once AdSense approves the site: fill in ADS, load this file from
   index.html after app.js, and put back the banner (#cookies, with buttons #cookies-yes and #cookies-no), the box (#advert), their styles
   and the privacy text, all in commit 6c3ba95. Nothing is loaded from Google, and no cookie is set, before a visitor says yes. */
(() => {
  // the AdSense account ('ca-pub-…') and the advert unit's number
  const ADS = { client: '', slot: '' }, KEY = 'snow-cookies-ads';
  if (!ADS.client || !ADS.slot) return;
  const $ = id => document.getElementById(id), bar = $('cookies');
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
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
  function choose(yes) {
    try { localStorage.setItem(KEY, yes ? 'yes' : 'no'); } catch { /* private mode: asked again next time */ }
    bar.hidden = true;
    if (yes) advert();
  }
  $('cookies-yes').onclick = () => choose(true);
  $('cookies-no').onclick = () => choose(false);
  if (saved() === 'yes') advert(); else if (saved() !== 'no') bar.hidden = false;
})();
