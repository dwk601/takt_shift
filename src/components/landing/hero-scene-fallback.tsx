interface HeroSceneFallbackProps {
	message?: string;
}

export function HeroSceneFallback({
	message = "WebGPU scene unavailable",
}: HeroSceneFallbackProps) {
	return (
		<div
			aria-label="Factory schedule visual"
			className="hero-scene-fallback"
			role="img"
		>
			<div className="hero-fallback-heading">
				<span className="font-mono text-xs uppercase tracking-[0.14em] text-accent">
					Factory view
				</span>
				<strong className="mt-2 block text-sm font-semibold text-fg">
					{message}
				</strong>
			</div>
			<div aria-hidden="true" className="hero-fallback-map">
				<div className="hero-fallback-rail" />
				<div className="hero-fallback-lanes">
					{["MIX-01", "MIX-02", "PACK-01"].map((machine) => (
						<div className="hero-fallback-lane" key={machine}>
							<span className="font-mono text-[0.65rem] font-semibold text-fg-muted">
								{machine}
							</span>
							<span className="hero-fallback-block hero-fallback-block-accent" />
							<span className="hero-fallback-block" />
							<span className="hero-fallback-block hero-fallback-block-strong" />
							<span className="hero-fallback-block" />
						</div>
					))}
				</div>
			</div>
			<p className="max-w-xs text-xs leading-5 text-fg-muted">
				The scheduling workspace remains available without the animated view.
			</p>
		</div>
	);
}
