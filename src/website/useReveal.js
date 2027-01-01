// Sections marked data-reveal rise into place as they are reached. The page is written fully
// visible (search engines, no scripts); only what is still below the screen is held back.
import { useEffect } from 'react';

export default function useReveal() {
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !window.IntersectionObserver) return undefined;
    const observer = new IntersectionObserver((entries) => {
      let order = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.style.transitionDelay = `${order++ * 90}ms`;
        delete entry.target.dataset.waiting;
        observer.unobserve(entry.target);
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    const held = [...document.querySelectorAll('[data-reveal]')].filter((element) => element.getBoundingClientRect().top > window.innerHeight);
    for (const element of held) {
      element.dataset.waiting = '';
      observer.observe(element);
    }
    return () => {
      observer.disconnect();
      for (const element of held) delete element.dataset.waiting;
    };
  }, []);
}
