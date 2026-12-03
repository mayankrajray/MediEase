import { cx } from "@/components/ui/cx";
import { Logo } from "@/components/ui/Logo";

/** The tracker's short names for the form's five steps, in order (ApplyForm's STEPS). */
export const TRACKER_STEPS = ["Who is applying", "Clinic", "Owner", "Doctors", "Review"] as const;

/**
 * The top bar of applying to join MediEase (the developer's design, "Progressive Role Matrix",
 * 29 Nov 2026). The logo sits exactly where the landing page's does (the developer: the same
 * place as the front page): the same `Logo`, at the left edge of a full-width 64 px bar with the
 * landing bar's padding (16 / 24 / 32 px). Beside it, from tablet width, "Apply to join
 * MediEase"; while the form is open, the five steps on the right (under the logo on a phone). The
 * current step is a teal pill with its number (`aria-current="step"`), done steps carry a tick,
 * later ones are plain grey words (slate-500, 4.6:1 and more on white).
 *
 * `homeHref` names the landing page's language (`/?lang=en` or `/?lang=hi`): without it the
 * landing page falls back to the patient app's language cookie, which may be Hindi. Only the logo
 * links home; the words beside it are plain text. The link is a plain `<a>`: the landing page
 * has its own layout, so a full load loses nothing, and next/link would add about 3 KB to the
 * form's first load (NFR-02, 200 KB).
 */
export function ApplyHeader({ current, homeHref = "/" }: { current?: number; homeHref?: string }) {
  return (
    <header className="w-full border-b border-line bg-surface">
      <div className="flex flex-col gap-x-6 px-4 sm:px-6 md:h-16 md:flex-row md:items-center md:justify-between lg:px-8">
        <div className="flex h-16 shrink-0 items-center gap-2">
          <a href={homeHref} className="inline-flex min-h-11 shrink-0 items-center rounded-lg pr-2">
            <Logo />
          </a>
          <span aria-hidden="true" className="hidden h-5 w-px bg-line sm:block" />
          <p className="hidden pl-2 text-sm text-slate-600 sm:block">Apply to join MediEase</p>
        </div>

        {current !== undefined && (
          <ol aria-label="Application steps" className="-mt-1 flex flex-wrap items-center gap-1.5 pb-3 text-xs sm:gap-2 md:mt-0 md:pb-0">
            {TRACKER_STEPS.map((name, i) => (
              <li key={name} aria-current={i === current ? "step" : undefined} className="inline-flex items-center gap-1.5 sm:gap-2">
                {i > 0 && (
                  <span aria-hidden="true" className="text-slate-400">
                    ›
                  </span>
                )}
                {i === current ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 font-semibold text-brand-800">
                    <span aria-hidden="true" className="me-apply-num grid size-4 place-items-center rounded-full bg-brand-700 text-white" data-numeric>
                      {i + 1}
                    </span>
                    {name}
                  </span>
                ) : (
                  <span className={cx("inline-flex items-center gap-1 px-1.5 font-medium", i < current ? "text-brand-800" : "text-slate-500")}>
                    {i < current && <span aria-hidden="true">✓</span>}
                    {name}
                    {i < current && <span className="sr-only"> (done)</span>}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </header>
  );
}
