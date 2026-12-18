// Google Play build guard for winlew.co.
//
// The WinLEW Play app (co.winlew.app, 1.0.2+) is a shell that shows these live
// pages, and it adds "WinLEWPlay/1" to the WebView's user agent. Play
// suspended 1.0.1 on 2026-12-02 under its Device and Network Abuse policy: an
// app from Play may not get users to download or install apps from outside
// Play, and these pages linked to the sideloaded beta APK and to the direct
// Oxyon Wallet APK.
//
// Inside the Play app only, this script:
//   - hides links to APKs and APK download pages, and anything marked
//     data-sideload (beta notes, checksums and similar text around them);
//   - points "get Oxyon Wallet" links at its Google Play listing;
//   - refuses taps on any such link that appears later.
// In a normal browser it does nothing; the beta download page stays public.
//
// Backstops: .htaccess sends Play-app requests for those paths back to /app/,
// and the app's PlaySafeWebViewClient refuses them natively.
(function () {
  'use strict';
  var ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  if (!/\bWinLEWPlay\//.test(ua)) return;
  if (window.__winlewPlaySafe) return;
  window.__winlewPlaySafe = true;

  var WALLET_PLAY = 'https://play.google.com/store/apps/details?id=io.oxyon.wallet';

  function parse(href) {
    try { return new URL(href, location.href); } catch (e) { return null; }
  }
  function isWalletAndroid(url) {
    return /^(www\.)?oxyon\.io$/i.test(url.hostname) && /^\/wallet\/android(\/|$)/i.test(url.pathname);
  }
  function isSideload(url) {
    if (/\.(apk|xapk|apks)$/i.test(url.pathname)) return true;
    if (/^\/jdid93hf8dh(\/|$)/i.test(url.pathname)) return true;
    if (/(^|\.)oxyon\.io$/i.test(url.hostname) && /^\/downloads\//i.test(url.pathname)) return true;
    return false;
  }

  function fixLink(a) {
    var url = parse(a.getAttribute('href') || '');
    if (!url) return;
    if (isWalletAndroid(url)) {
      a.setAttribute('href', WALLET_PLAY);
      a.setAttribute('rel', 'noopener');
      return;
    }
    if (isSideload(url)) a.hidden = true;
  }
  function sweep(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.matches && root.matches('a[href]')) fixLink(root);
    var links = root.querySelectorAll('a[href]');
    for (var i = 0; i < links.length; i++) fixLink(links[i]);
  }

  var style = document.createElement('style');
  style.textContent = '.winlew-play [data-sideload]{display:none!important}';
  (document.head || document.documentElement).appendChild(style);
  document.documentElement.classList.add('winlew-play');

  // Taps on anything that slipped past the sweep (links built later by script).
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var url = parse(a.getAttribute('href') || '');
    if (!url) return;
    if (isWalletAndroid(url)) { a.setAttribute('href', WALLET_PLAY); return; }
    if (isSideload(url)) { e.preventDefault(); e.stopImmediatePropagation(); a.hidden = true; }
  }, true);

  function start() {
    sweep(document);
    if (typeof MutationObserver === 'function') {
      new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          var r = records[i];
          if (r.type === 'attributes') { fixLink(r.target); continue; }
          for (var j = 0; j < r.addedNodes.length; j++) sweep(r.addedNodes[j]);
        }
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
