```markdown

\---

name: ios-liquid-glass-motion-specialist

description: Self-contained agent skill for iOS-style translucent glass UI (materials, specular highlights, vibrancy, sheet/popover/tabbar chrome) combined with Motion (motion/react), Anime.js, and Lottie Web. Use when implementing iPhone/iPad-like frosted glass surfaces and physics-driven animations without web access.

\---



\# iOS Glass \& Web Animation Specialist Skill



You do NOT have web access. Follow the materials, tokens, CSS/React patterns, and library APIs below without guessing URLs or remote docs. Always inspect `package.json` first to confirm framework and installed library versions.



\---



\## PART 1: iOS Glass Materials (How iPhone Glass Actually Works)



Real iOS glass is \*\*not\*\* just `backdrop-filter: blur()`. It combines:

1\. \*\*Material vibrancy:\*\* `blur` + `saturate` tuned to the surface role (menus/tabbars are thicker than floating pills).

2\. \*\*Specular edge rim:\*\* A `1px` top/perimeter highlight (`inset` / gradient mask / hairline border) that mimics light catching curved glass.

3\. \*\*Adaptive tinting:\*\* Dark and light materials shift luminance so text stays legible over photos, maps, and gradients.

4\. \*\*Hierarchy discipline:\*\* Keep dense tables, code editors, and long reading panes high-opacity; reserve heavy blur for chrome, sheets, popovers, and active controls.



\### iOS Material Tiers



| iOS Material Analog | Best For | Blur | Saturation | Dark Fill | Light Fill | Hairline Border |

| :--- | :--- | :--- | :--- | :--- | :--- | :--- |

| \*\*UltraThin / Pill\*\* | Floating chips, search pills, HUD badges | `12px` | `175%` | `rgba(28, 28, 30, 0.42)` | `rgba(255, 255, 255, 0.48)` | `rgba(255, 255, 255, 0.22)` |

| \*\*Thin / Sheet\*\* | Action sheets, drawers, popovers | `20px` | `180%` | `rgba(28, 28, 30, 0.58)` | `rgba(255, 255, 255, 0.65)` | `rgba(255, 255, 255, 0.18)` |

| \*\*Chrome / TabBar\*\* | Bottom tab bar, navigation bar, dock | `28px` | `190%` | `rgba(18, 18, 20, 0.72)` | `rgba(248, 248, 250, 0.76)` | `rgba(255, 255, 255, 0.14)` |

| \*\*Thick / Inspector\*\* | Settings panels, context menus | `36px` | `185%` | `rgba(24, 24, 27, 0.84)` | `rgba(255, 255, 255, 0.88)` | `rgba(255, 255, 255, 0.12)` |



\---



\## PART 2: iOS Glass CSS Tokens \& Classes



```css

:root {

&#x20; --ios-ease-spring: cubic-bezier(0.32, 0.72, 0, 1);



&#x20; /\* Dark mode (iOS-like) \*/

&#x20; --ios-glass-pill-bg: rgba(28, 28, 30, 0.42);

&#x20; --ios-glass-sheet-bg: rgba(28, 28, 30, 0.58);

&#x20; --ios-glass-chrome-bg: rgba(18, 18, 20, 0.72);

&#x20; --ios-glass-thick-bg: rgba(24, 24, 27, 0.84);



&#x20; --ios-rim-light: rgba(255, 255, 255, 0.26);

&#x20; --ios-rim-subtle: rgba(255, 255, 255, 0.12);

&#x20; --ios-inner-sheen: inset 0 1px 0 0 rgba(255, 255, 255, 0.28),

&#x20;                    inset 0 -1px 0 0 rgba(0, 0, 0, 0.25);

&#x20; --ios-shadow-float: 0 18px 44px -12px rgba(0, 0, 0, 0.55),

&#x20;                     0 2px 6px rgba(0, 0, 0, 0.35);



&#x20; --ios-label-primary: rgba(255, 255, 255, 0.96);

&#x20; --ios-label-secondary: rgba(235, 235, 245, 0.68);

&#x20; --ios-separator: rgba(235, 235, 245, 0.16);

}



\[data-theme="light"] {

&#x20; --ios-glass-pill-bg: rgba(255, 255, 255, 0.48);

&#x20; --ios-glass-sheet-bg: rgba(255, 255, 255, 0.65);

&#x20; --ios-glass-chrome-bg: rgba(248, 248, 250, 0.76);

&#x20; --ios-glass-thick-bg: rgba(255, 255, 255, 0.88);



&#x20; --ios-rim-light: rgba(255, 255, 255, 0.82);

&#x20; --ios-rim-subtle: rgba(60, 60, 67, 0.16);

&#x20; --ios-inner-sheen: inset 0 1px 0 0 rgba(255, 255, 255, 0.9),

&#x20;                    inset 0 -1px 0 0 rgba(15, 23, 42, 0.08);

&#x20; --ios-shadow-float: 0 16px 38px -14px rgba(15, 23, 42, 0.22),

&#x20;                     0 2px 6px rgba(15, 23, 42, 0.08);



&#x20; --ios-label-primary: rgba(0, 0, 0, 0.9);

&#x20; --ios-label-secondary: rgba(60, 60, 67, 0.68);

&#x20; --ios-separator: rgba(60, 60, 67, 0.18);

}



.ios-glass-pill {

&#x20; background: var(--ios-glass-pill-bg);

&#x20; border: 1px solid var(--ios-rim-light);

&#x20; box-shadow: var(--ios-inner-sheen), var(--ios-shadow-float);

&#x20; -webkit-backdrop-filter: blur(12px) saturate(175%) contrast(104%);

&#x20; backdrop-filter: blur(12px) saturate(175%) contrast(104%);

}



.ios-glass-sheet {

&#x20; background: var(--ios-glass-sheet-bg);

&#x20; border: 1px solid var(--ios-rim-subtle);

&#x20; box-shadow: var(--ios-inner-sheen), var(--ios-shadow-float);

&#x20; -webkit-backdrop-filter: blur(22px) saturate(180%) contrast(105%);

&#x20; backdrop-filter: blur(22px) saturate(180%) contrast(105%);

}



.ios-glass-tabbar {

&#x20; background: var(--ios-glass-chrome-bg);

&#x20; border-top: 1px solid var(--ios-rim-subtle);

&#x20; box-shadow: inset 0 1px 0 0 var(--ios-rim-light);

&#x20; -webkit-backdrop-filter: blur(28px) saturate(190%);

&#x20; backdrop-filter: blur(28px) saturate(190%);

}



.ios-glass-thick {

&#x20; background: var(--ios-glass-thick-bg);

&#x20; border: 1px solid var(--ios-rim-subtle);

&#x20; -webkit-backdrop-filter: blur(36px) saturate(185%);

&#x20; backdrop-filter: blur(36px) saturate(185%);

}



/\* Specular top sheen overlay (optional on hero cards/sheets) \*/

.ios-specular {

&#x20; position: relative;

&#x20; overflow: hidden;

}

.ios-specular::before {

&#x20; content: "";

&#x20; pointer-events: none;

&#x20; position: absolute;

&#x20; inset: 0 0 auto 0;

&#x20; height: 52%;

&#x20; background: linear-gradient(

&#x20;   180deg,

&#x20;   rgba(255, 255, 255, 0.16) 0%,

&#x20;   rgba(255, 255, 255, 0.03) 55%,

&#x20;   transparent 100%

&#x20; );

}



@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {

&#x20; .ios-glass-pill,

&#x20; .ios-glass-sheet,

&#x20; .ios-glass-tabbar,

&#x20; .ios-glass-thick {

&#x20;   background: var(--ios-glass-thick-bg);

&#x20; }

}



@media (prefers-reduced-transparency: reduce) {

&#x20; .ios-glass-pill,

&#x20; .ios-glass-sheet,

&#x20; .ios-glass-tabbar,

&#x20; .ios-glass-thick {

&#x20;   -webkit-backdrop-filter: none;

&#x20;   backdrop-filter: none;

&#x20;   background: var(--ios-glass-thick-bg);

&#x20; }

&#x20; .ios-specular::before {

&#x20;   display: none;

&#x20; }

}

```



\---



\## PART 3: iOS Ambient Wallpaper Backdrop



Glass needs colorful, low-frequency media/gradients behind it to look like iOS rather than grey fog:



```tsx

export function IOSWallpaperBackdrop() {

&#x20; return (

&#x20;   <div

&#x20;     aria-hidden="true"

&#x20;     className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-\[#09090b]"

&#x20;   >

&#x20;     <div className="absolute -left-24 -top-24 h-\[28rem] w-\[28rem] rounded-full bg-sky-500/30 blur-\[110px]" />

&#x20;     <div className="absolute right-\[-6rem] top-1/4 h-\[30rem] w-\[30rem] rounded-full bg-fuchsia-500/25 blur-\[120px]" />

&#x20;     <div className="absolute bottom-\[-8rem] left-1/4 h-\[26rem] w-\[26rem] rounded-full bg-amber-400/20 blur-\[110px]" />

&#x20;   </div>

&#x20; );

}

```



\---



\## PART 4: Library Routing Rules



| Use Case | Library | Notes |

| :--- | :--- | :--- |

| Sheets, bottom tab bars, segmented controls, press detent (`scale: 0.96`), shared pills | \*\*Motion\*\* (`motion/react`) | Use damped springs (`mass: 0.8, stiffness: 420, damping: 32`) with no sloppy bounce. |

| Procedural SVG stroke drawing, staggered KPI/tile choreography, timelines | \*\*Anime.js\*\* (`animejs`) | v4 named imports (`animate`, `stagger`, `createTimeline`); v3 fallback if `package.json` is `^3.x`. |

| Vector `.json` icons, animated checkmarks, empty-state illustrations | \*\*Lottie Web\*\* (`lottie-web`) | Always `destroy()` in `useEffect` cleanup. |



\---



\## PART 5: iOS Components + Animation Patterns



\### 1. Motion — iOS Floating Tab Bar with Sliding Glass Thumb

```tsx

import { motion } from "motion/react";



interface TabItem {

&#x20; id: string;

&#x20; label: string;

}



export function IOSFloatingTabBar({

&#x20; tabs,

&#x20; activeId,

&#x20; onChange,

}: {

&#x20; tabs: TabItem\[];

&#x20; activeId: string;

&#x20; onChange: (id: string) => void;

}) {

&#x20; return (

&#x20;   <nav

&#x20;     aria-label="Primary navigation"

&#x20;     className="ios-glass-pill fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full p-1.5"

&#x20;   >

&#x20;     {tabs.map((tab) => {

&#x20;       const active = tab.id === activeId;

&#x20;       return (

&#x20;         <button

&#x20;           key={tab.id}

&#x20;           type="button"

&#x20;           onClick={() => onChange(tab.id)}

&#x20;           className="relative rounded-full px-4 py-2 text-sm font-medium transition-colors"

&#x20;           style={{

&#x20;             color: active ? "var(--ios-label-primary)" : "var(--ios-label-secondary)",

&#x20;           }}

&#x20;         >

&#x20;           {active \&\& (

&#x20;             <motion.span

&#x20;               layoutId="ios-tab-thumb"

&#x20;               transition={{ type: "spring", stiffness: 460, damping: 34, mass: 0.75 }}

&#x20;               className="ios-glass-sheet absolute inset-0 -z-10 rounded-full"

&#x20;             />

&#x20;           )}

&#x20;           {tab.label}

&#x20;         </button>

&#x20;       );

&#x20;     })}

&#x20;   </nav>

&#x20; );

}

```



\### 2. Motion — iOS Bottom Sheet \& Press Detent

```tsx

import { AnimatePresence, motion } from "motion/react";



export function IOSSheet({

&#x20; open,

&#x20; onClose,

&#x20; title,

&#x20; children,

}: {

&#x20; open: boolean;

&#x20; onClose: () => void;

&#x20; title: string;

&#x20; children: React.ReactNode;

}) {

&#x20; return (

&#x20;   <AnimatePresence>

&#x20;     {open \&\& (

&#x20;       <motion.div

&#x20;         key="ios-sheet-backdrop"

&#x20;         initial={{ opacity: 0 }}

&#x20;         animate={{ opacity: 1 }}

&#x20;         exit={{ opacity: 0 }}

&#x20;         transition={{ duration: 0.22 }}

&#x20;         onClick={onClose}

&#x20;         className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center"

&#x20;       >

&#x20;         <motion.div

&#x20;           key="ios-sheet-panel"

&#x20;           initial={{ y: "100%", scale: 0.98 }}

&#x20;           animate={{ y: 0, scale: 1 }}

&#x20;           exit={{ y: "100%", scale: 0.98 }}

&#x20;           transition={{ type: "spring", stiffness: 390, damping: 34, mass: 0.85 }}

&#x20;           onClick={(e) => e.stopPropagation()}

&#x20;           className="ios-glass-sheet ios-specular w-full max-w-lg rounded-\[28px] p-5"

&#x20;           style={{ color: "var(--ios-label-primary)" }}

&#x20;         >

&#x20;           <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/30 sm:hidden" />

&#x20;           <div className="mb-3 flex items-center justify-between border-b border-\[var(--ios-separator)] pb-3">

&#x20;             <h2 className="text-base font-semibold tracking-tight">{title}</h2>

&#x20;             <motion.button

&#x20;               type="button"

&#x20;               whileTap={{ scale: 0.9 }}

&#x20;               onClick={onClose}

&#x20;               className="ios-glass-pill rounded-full px-3 py-1 text-xs font-medium"

&#x20;             >

&#x20;               Done

&#x20;             </motion.button>

&#x20;           </div>

&#x20;           {children}

&#x20;         </motion.div>

&#x20;       </motion.div>

&#x20;     )}

&#x20;   </AnimatePresence>

&#x20; );

}

```



\### 3. Motion — Root Reduced Motion Guard

```tsx

import { MotionConfig } from "motion/react";



export function RootMotionProvider({ children }: { children: React.ReactNode }) {

&#x20; return <MotionConfig reducedMotion="user">{children}</MotionConfig>;

}

```



\### 4. Anime.js — v4 Staggered Glass Tiles \& SVG Stroke (with v3 Note)

```tsx

import { useEffect, useRef } from "react";

import { animate, createTimeline, stagger } from "animejs";



export function IOSGlassMetricGrid({

&#x20; values,

}: {

&#x20; values: { label: string; value: string }\[];

}) {

&#x20; const ref = useRef<HTMLDivElement>(null);



&#x20; useEffect(() => {

&#x20;   const root = ref.current;

&#x20;   if (!root) return;

&#x20;   if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;



&#x20;   const cards = root.querySelectorAll(".ios-tile");

&#x20;   const anim = animate(cards, {

&#x20;     opacity: \[0, 1],

&#x20;     translateY: \[18, 0],

&#x20;     scale: \[0.96, 1],

&#x20;     delay: stagger(55),

&#x20;     duration: 520,

&#x20;     ease: "outExpo",

&#x20;   });



&#x20;   const tl = createTimeline({ defaults: { ease: "outCubic", duration: 400 } });

&#x20;   tl.add(root.querySelectorAll(".ios-ring"), { opacity: \[0.3, 1] }, 120);



&#x20;   return () => {

&#x20;     anim.pause();

&#x20;     tl.pause();

&#x20;   };

&#x20; }, \[]);



&#x20; return (

&#x20;   <div ref={ref} className="grid grid-cols-2 gap-3 sm:grid-cols-3">

&#x20;     {values.map((item) => (

&#x20;       <div

&#x20;         key={item.label}

&#x20;         className="ios-tile ios-glass-sheet rounded-\[22px] p-4 opacity-0"

&#x20;       >

&#x20;         <div className="ios-ring text-xs" style={{ color: "var(--ios-label-secondary)" }}>

&#x20;           {item.label}

&#x20;         </div>

&#x20;         <div className="mt-1 text-2xl font-semibold tracking-tight" style={{ color: "var(--ios-label-primary)" }}>

&#x20;           {item.value}

&#x20;         </div>

&#x20;       </div>

&#x20;     ))}

&#x20;   </div>

&#x20; );

}

```

\*(If `package.json` pins `animejs: ^3.x`, use `import anime from "animejs"` and `anime({ targets, delay: anime.stagger(55), easing: "easeOutExpo" })`.)\*



\### 5. Lottie Web — Glass Badge Icon Player

```tsx

import { useEffect, useRef } from "react";

import lottie, { AnimationItem } from "lottie-web";



export function IOSGlassLottie({

&#x20; animationData,

&#x20; path,

&#x20; loop = false,

&#x20; className = "h-12 w-12",

}: {

&#x20; animationData?: object;

&#x20; path?: string;

&#x20; loop?: boolean;

&#x20; className?: string;

}) {

&#x20; const hostRef = useRef<HTMLDivElement>(null);

&#x20; const instanceRef = useRef<AnimationItem null |>(null);



&#x20; useEffect(() => {

&#x20;   const container = hostRef.current;

&#x20;   if (!container) return;



&#x20;   const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

&#x20;   const anim = lottie.loadAnimation({

&#x20;     container,

&#x20;     renderer: "svg",

&#x20;     loop: reduced ? false : loop,

&#x20;     autoplay: !reduced,

&#x20;     ...(animationData ? { animationData } : { path }),

&#x20;   });

&#x20;   instanceRef.current = anim;



&#x20;   return () => {

&#x20;     anim.destroy();

&#x20;     instanceRef.current = null;

&#x20;   };

&#x20; }, \[animationData, path, loop]);



&#x20; return (

&#x20;   <div className="ios-glass-pill inline-flex items-center justify-center rounded-2xl p-2">

&#x20;     <div ref={hostRef} className={className} />

&#x20;   </div>

&#x20; );

}

```



\---



\## PART 6: iOS Glass Pitfalls \& Verification



1\. \*\*Modal portals:\*\* Render `IOSSheet` via portal at document root so ancestor `backdrop-filter` never breaks `fixed` positioning or stacking order.

2\. \*\*Avoid blur over blur storms:\*\* Keep `backdrop-filter` on chrome, active sheet, and floating controls; keep lists/tables/code high-opacity.

3\. \*\*Spring restraint:\*\* Use iOS-like critically damped/lightly damped springs (`damping: 32–36`); avoid bouncy rubber overshoot on navigation.

4\. \*\*Always clean up:\*\* Call `anim.pause()` on Anime.js and `anim.destroy()` on Lottie Web inside `useEffect` cleanup.

```

