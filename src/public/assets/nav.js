// Shared site nav behavior: hamburger toggle + active-link marking.
// Works with any page using the standard .nav > .navInner > .navLinks markup,
// with a .navToggle button (aria-controls pointing at the .navLinks id).
(function () {
  function setNavHeight() {
    const nav = document.querySelector('.nav');
    if (nav) document.documentElement.style.setProperty('--nav-h', `${Math.ceil(nav.getBoundingClientRect().height)}px`);
  }

  function closeMenu(toggle, links) {
    links.classList.remove('navOpen');
    toggle.setAttribute('aria-expanded', 'false');
  }

  function openMenu(toggle, links) {
    links.classList.add('navOpen');
    toggle.setAttribute('aria-expanded', 'true');
  }

  function wireToggle(toggle) {
    const targetId = toggle.getAttribute('aria-controls');
    const links = targetId ? document.getElementById(targetId) : toggle.parentElement?.querySelector('.navLinks');
    if (!links) return;

    toggle.addEventListener('click', (event) => {
      event.stopPropagation();
      if (links.classList.contains('navOpen')) closeMenu(toggle, links);
      else openMenu(toggle, links);
    });

    links.addEventListener('click', (event) => {
      if (event.target.closest('a')) closeMenu(toggle, links);
    });

    document.addEventListener('click', (event) => {
      if (!links.classList.contains('navOpen')) return;
      if (links.contains(event.target) || toggle.contains(event.target)) return;
      closeMenu(toggle, links);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMenu(toggle, links);
    });
  }

  function markActiveLinks() {
    const here = window.location.pathname.replace(/\/index\.html$/, '/');
    document.querySelectorAll('.navLinks a[href], .arcadeLinks a[href]').forEach((link) => {
      let linkPath;
      try {
        linkPath = new URL(link.getAttribute('href'), window.location.origin).pathname.replace(/\/index\.html$/, '/');
      } catch {
        return;
      }
      if (linkPath && linkPath === here) link.classList.add('active');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    setNavHeight();
    document.querySelectorAll('.navToggle').forEach(wireToggle);
    markActiveLinks();
  });

  window.addEventListener('resize', setNavHeight);
})();
