/* Analytics for every page: Google Analytics 4 (Google tag) and Vercel Web Analytics.
   Production only: it runs on https://www.oenergylab.com and nowhere else, so local servers (localhost,
   127.0.0.1), file:// pages, *.vercel.app previews and branch deployments send no analytics requests.
   oenergylab.com without www redirects (308) to www, so no live visitor is missed.
   Pages load it once in <head>: <script async src="/shared/js/analytics.js"></script>.
   Tool events (site.js, search.js) call gtag only when this file has defined it. */
(function () {
  if (location.protocol !== 'https:' || location.hostname !== 'www.oenergylab.com') return;

  // Google tag: same loader and measurement ID as the former inline snippet
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', 'G-FSNWF5QMP9');
  var g = document.createElement('script');
  g.async = true;
  g.src = 'https://www.googletagmanager.com/gtag/js?id=GTM-WMV8R23W';
  document.head.appendChild(g);

  // Vercel Web Analytics (visitors and page views; no cookies)
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  var v = document.createElement('script');
  v.defer = true;
  v.src = '/_vercel/insights/script.js';
  document.head.appendChild(v);
})();
