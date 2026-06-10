import gsap from 'gsap';

const ACCENT_CLASS = 'is-accented';

function initHoverEffect() {
	const container = document.querySelector('[data-hover-group]');
	if (!container) return () => {};

	const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const handlers: Array<{ el: Element; enter: () => void; leave: () => void }> = [];

	const ctx = gsap.context(() => {
		Array.from(container.children).forEach((el) => {
			if (!prefersReduced) gsap.set(el, { scale: 1 });

			const enter = () => {
				container.querySelectorAll(`.${ACCENT_CLASS}`).forEach((card) => {
					if (card !== el) card.classList.remove(ACCENT_CLASS);
				});
				el.classList.add(ACCENT_CLASS);

				if (!prefersReduced) {
					gsap.to(el, {
						scale: 1.05,
						duration: 0.5,
						ease: 'power2.inOut',
					});
				}
			};

			const leave = () => {
				el.classList.remove(ACCENT_CLASS);

				if (!prefersReduced) {
					gsap.to(el, {
						scale: 1,
						duration: 0.5,
						ease: 'power2.inOut',
					});
				}
			};

			el.addEventListener('mouseenter', enter);
			el.addEventListener('mouseleave', leave);
			handlers.push({ el, enter, leave });
		});
	}, container);

	return () => {
		handlers.forEach(({ el, enter, leave }) => {
			el.removeEventListener('mouseenter', enter);
			el.removeEventListener('mouseleave', leave);
		});
		ctx.revert();
	};
}

export { initHoverEffect };
