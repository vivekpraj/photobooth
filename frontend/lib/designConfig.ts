export type WebsiteTheme = "darkroom" | "retro" | "y2k" | "minimal";
export type PhotostripFormat =
  | "classic"
  | "polaroid"
  | "film_negative"
  | "contact_sheet";
export type VisualStyling =
  | "subtle_elegant"
  | "rich_expressive"
  | "playful_animated"
  | "analog_nostalgic";

export interface DesignConfig {
  website_theme: WebsiteTheme;
  photostrip_format: PhotostripFormat;
  visual_styling: VisualStyling;
  caption: string;
}

export const DEFAULT_DESIGN_CONFIG: DesignConfig = {
  website_theme: "darkroom",
  photostrip_format: "classic",
  visual_styling: "subtle_elegant",
  caption: "",
};

export interface WebsiteThemeMeta {
  id: WebsiteTheme;
  code: string;
  name: string;
  subtitle: string;
  swatchColors: [string, string, string];
  shellClass: string;
  surfaceClass: string;
  textClass: string;
  mutedTextClass: string;
  accentClass: string;
  buttonPrimaryClass: string;
  buttonSecondaryClass: string;
  headingFontClass: string;
  badgeClass: string;
  inputClass: string;
  glowColor: string;
}

export interface PhotostripFormatMeta {
  id: PhotostripFormat;
  code: string;
  name: string;
  subtitle: string;
  gridLabel: string;
  cellAspectRatio: number;
  canvasWidth: number;
  canvasHeight: number;
}

export const CONSTANT_APP_SHELL = {
  shellClass: "bg-[#161513] text-[#efe9de]",
  surfaceClass:
    "bg-[#1c1a18] border border-[#efe9de]/[0.08]",
  raisedClass:
    "bg-[#262421] border border-[#efe9de]/[0.08]",
  textClass: "text-[#efe9de]",
  secondaryTextClass: "text-[#aaa398]",
  mutedTextClass: "text-[#8a847a]",
  accentClass: "text-[#e5853b]",
  buttonPrimaryClass:
    "bg-[#efe9de] hover:bg-[#e2dacb] text-[#161513] font-medium border border-[#efe9de]",
  buttonSecondaryClass:
    "bg-[#262421] hover:bg-[#2f2c28] text-[#efe9de] font-medium border border-[#efe9de]/[0.08]",
  headingFontClass: "font-sans tracking-[-0.02em] font-medium",
  badgeClass:
    "bg-[#262421] text-[#aaa398] border border-[#efe9de]/[0.08] font-mono",
  inputClass:
    "bg-[#12110f] border border-[#efe9de]/[0.12] text-[#efe9de] placeholder:text-[#8a847a] focus:border-[#e5853b]",
};

export interface VisualStylingMeta {
  id: VisualStyling;
  code: string;
  name: string;
  subtitle: string;
  cardBorderClass: string;
  previewFilterCss: string;
  canvasFilter: string;
  grainAlpha: number;
  vignetteAlpha: number;
  warmTintAlpha: number;
  ringLightAlpha: number;
  rimColor: string;
  lightLeak: boolean;
  lcdTimestamp: boolean;
  stickers: boolean;
  doubleFrame: boolean;
  roundedCells: boolean;
  bounceMotion: boolean;
}

export const WEBSITE_THEMES: Record<WebsiteTheme, WebsiteThemeMeta> = {
  darkroom: {
    id: "darkroom",
    code: "01",
    name: "Darkroom",
    subtitle: "Premium Cinematic",
    swatchColors: ["#09080f", "#7c3aed", "#ec4899"],
    shellClass:
      "bg-[#07060c] text-zinc-100 bg-[radial-gradient(ellipse_at_top,_rgba(139,92,246,0.25),transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(236,72,153,0.12),transparent_50%)]",
    surfaceClass:
      "bg-zinc-900/80 backdrop-blur-xl border border-violet-400/25 shadow-[0_20px_60px_rgba(88,28,135,0.28)]",
    textClass: "text-zinc-50",
    mutedTextClass: "text-zinc-400",
    accentClass: "text-violet-400",
    buttonPrimaryClass:
      "bg-gradient-to-r from-violet-600 via-fuchsia-600 to-indigo-500 hover:brightness-110 text-white shadow-[0_0_24px_rgba(139,92,246,0.5)] border border-violet-300/30",
    buttonSecondaryClass:
      "bg-zinc-800/90 hover:bg-zinc-700/90 text-zinc-100 border border-zinc-700/80",
    headingFontClass: "font-sans tracking-tight font-extrabold",
    badgeClass:
      "bg-violet-500/15 text-violet-300 border border-violet-400/35 font-mono",
    inputClass:
      "bg-black/40 border border-violet-400/25 text-zinc-100 placeholder:text-zinc-500 focus:border-violet-400",
    glowColor: "rgba(139, 92, 246, 0.45)",
  },
  retro: {
    id: "retro",
    code: "02",
    name: "Retro",
    subtitle: "Vintage Photobooth",
    swatchColors: ["#f2e3c6", "#c23b22", "#3b2614"],
    shellClass:
      "bg-[#f2e3c6] text-[#2e1d0f] bg-[radial-gradient(#c9b38c_1px,transparent_1px)] [background-size:18px_18px]",
    surfaceClass:
      "bg-[#fcf6e8] border-2 border-[#3b2614] shadow-[5px_5px_0px_#3b2614]",
    textClass: "text-[#2e1d0f]",
    mutedTextClass: "text-[#6e5239]",
    accentClass: "text-[#c23b22]",
    buttonPrimaryClass:
      "bg-[#c23b22] hover:bg-[#a8301a] text-[#fff9ee] border-2 border-[#3b2614] shadow-[3px_3px_0px_#3b2614] active:translate-x-[1px] active:translate-y-[1px]",
    buttonSecondaryClass:
      "bg-[#efe2c6] hover:bg-[#e5d3ad] text-[#2e1d0f] border-2 border-[#3b2614] shadow-[2px_2px_0px_#3b2614]",
    headingFontClass: "font-serif tracking-normal font-black",
    badgeClass:
      "bg-[#f5d5a7] text-[#3b2614] border-2 border-[#3b2614] font-mono font-bold",
    inputClass:
      "bg-[#fffaf0] border-2 border-[#3b2614] text-[#2e1d0f] placeholder:text-[#8c7056] focus:border-[#c23b22]",
    glowColor: "rgba(194, 59, 34, 0.3)",
  },
  y2k: {
    id: "y2k",
    code: "03",
    name: "Y2K",
    subtitle: "Playful & Chrome",
    swatchColors: ["#ff6ec7", "#38bdf8", "#a3e635"],
    shellClass:
      "bg-gradient-to-br from-pink-200 via-sky-200 to-lime-100 text-slate-900",
    surfaceClass:
      "bg-white/75 backdrop-blur-xl border-2 border-pink-400/80 shadow-[0_12px_36px_rgba(236,72,153,0.22),inset_0_2px_0_rgba(255,255,255,0.9)]",
    textClass: "text-indigo-950",
    mutedTextClass: "text-fuchsia-700/80",
    accentClass: "text-pink-600",
    buttonPrimaryClass:
      "bg-gradient-to-b from-pink-400 via-fuchsia-500 to-violet-600 hover:brightness-110 text-white border-2 border-white shadow-[0_6px_20px_rgba(236,72,153,0.45),inset_0_2px_3px_rgba(255,255,255,0.65)]",
    buttonSecondaryClass:
      "bg-gradient-to-b from-white to-sky-100 hover:to-pink-100 text-indigo-950 border-2 border-sky-400 shadow-[0_4px_12px_rgba(56,189,248,0.25)]",
    headingFontClass: "font-sans tracking-wide font-black italic",
    badgeClass:
      "bg-gradient-to-r from-lime-300 to-cyan-300 text-indigo-950 border-2 border-white font-bold shadow-sm",
    inputClass:
      "bg-white/90 border-2 border-pink-300 text-indigo-950 placeholder:text-pink-400 focus:border-fuchsia-500",
    glowColor: "rgba(236, 72, 153, 0.4)",
  },
  minimal: {
    id: "minimal",
    code: "04",
    name: "Minimal",
    subtitle: "Editorial Print",
    swatchColors: ["#ffffff", "#171717", "#a3a3a3"],
    shellClass: "bg-[#f8f8f6] text-neutral-900",
    surfaceClass: "bg-white border border-neutral-300 shadow-none",
    textClass: "text-neutral-950",
    mutedTextClass: "text-neutral-500",
    accentClass: "text-neutral-900",
    buttonPrimaryClass:
      "bg-neutral-950 hover:bg-neutral-800 text-white border border-neutral-950 tracking-wide",
    buttonSecondaryClass:
      "bg-white hover:bg-neutral-100 text-neutral-900 border border-neutral-300",
    headingFontClass: "font-serif tracking-tight font-medium",
    badgeClass:
      "bg-neutral-100 text-neutral-800 border border-neutral-300 font-mono uppercase tracking-widest",
    inputClass:
      "bg-neutral-50 border border-neutral-300 text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-900",
    glowColor: "rgba(23, 23, 23, 0.12)",
  },
};

export const PHOTOSTRIP_FORMATS: Record<PhotostripFormat, PhotostripFormatMeta> =
  {
    classic: {
      id: "classic",
      code: "01",
      name: "Classic Split Strip",
      subtitle: "3×2 vertical strip with footer",
      gridLabel: "3×2 Vertical",
      cellAspectRatio: 4 / 3,
      canvasWidth: 960,
      canvasHeight: 2360,
    },
    polaroid: {
      id: "polaroid",
      code: "02",
      name: "Polaroid Stack",
      subtitle: "3 tilted overlapping cards",
      gridLabel: "3 Cards",
      cellAspectRatio: 4 / 3,
      canvasWidth: 1120,
      canvasHeight: 2140,
    },
    film_negative: {
      id: "film_negative",
      code: "03",
      name: "Film Negative",
      subtitle: "35mm strip with sprocket holes",
      gridLabel: "35mm Strip",
      cellAspectRatio: 4 / 3,
      canvasWidth: 1020,
      canvasHeight: 2360,
    },
    contact_sheet: {
      id: "contact_sheet",
      code: "04",
      name: "Contact Sheet",
      subtitle: "3×2 editorial index grid",
      gridLabel: "3×2 Grid",
      cellAspectRatio: 4 / 3,
      canvasWidth: 1240,
      canvasHeight: 1740,
    },
  };

export const VISUAL_STYLINGS: Record<VisualStyling, VisualStylingMeta> = {
  subtle_elegant: {
    id: "subtle_elegant",
    code: "01",
    name: "Ring Light Studio",
    subtitle: "Bright 4-cut glow & lifted shadows",
    cardBorderClass: "rounded-xl",
    previewFilterCss: "brightness(1.16) contrast(1.04) saturate(1.08)",
    canvasFilter: "brightness(1.16) contrast(1.04) saturate(1.08)",
    grainAlpha: 0,
    vignetteAlpha: 0.08,
    warmTintAlpha: 0.04,
    ringLightAlpha: 0.22,
    rimColor: "rgba(244, 180, 212, 0.25)",
    lightLeak: false,
    lcdTimestamp: false,
    stickers: false,
    doubleFrame: false,
    roundedCells: true,
    bounceMotion: false,
  },
  rich_expressive: {
    id: "rich_expressive",
    code: "02",
    name: "Noir B&W Spotlight",
    subtitle: "Dramatic monochrome & spotlight",
    cardBorderClass: "rounded-2xl ring-2 ring-current/20",
    previewFilterCss: "grayscale(1) contrast(1.38) brightness(1.02)",
    canvasFilter: "grayscale(1) contrast(1.38) brightness(1.02)",
    grainAlpha: 0.04,
    vignetteAlpha: 0.42,
    warmTintAlpha: 0,
    ringLightAlpha: 0.16,
    rimColor: "rgba(255, 255, 255, 0.18)",
    lightLeak: false,
    lcdTimestamp: false,
    stickers: false,
    doubleFrame: true,
    roundedCells: false,
    bounceMotion: false,
  },
  playful_animated: {
    id: "playful_animated",
    code: "03",
    name: "Sunset Pop & Washi",
    subtitle: "Warm golden glow, tape & stickers",
    cardBorderClass: "rounded-3xl",
    previewFilterCss: "saturate(1.42) brightness(1.12) contrast(1.08)",
    canvasFilter: "saturate(1.42) brightness(1.12) contrast(1.08)",
    grainAlpha: 0,
    vignetteAlpha: 0.06,
    warmTintAlpha: 0.12,
    ringLightAlpha: 0.18,
    rimColor: "rgba(251, 146, 60, 0.28)",
    lightLeak: false,
    lcdTimestamp: false,
    stickers: true,
    doubleFrame: false,
    roundedCells: true,
    bounceMotion: true,
  },
  analog_nostalgic: {
    id: "analog_nostalgic",
    code: "04",
    name: "Disposable '98",
    subtitle: "Light leaks, LCD date & film grain",
    cardBorderClass: "rounded-lg",
    previewFilterCss: "sepia(0.38) contrast(1.2) saturate(1.1) brightness(0.95)",
    canvasFilter: "sepia(0.38) contrast(1.2) saturate(1.1) brightness(0.95)",
    grainAlpha: 0.16,
    vignetteAlpha: 0.4,
    warmTintAlpha: 0.16,
    ringLightAlpha: 0.08,
    rimColor: "rgba(234, 88, 12, 0.35)",
    lightLeak: true,
    lcdTimestamp: true,
    stickers: false,
    doubleFrame: false,
    roundedCells: false,
    bounceMotion: false,
  },
};

export interface ResolvedDesignTokens {
  config: DesignConfig;
  theme: WebsiteThemeMeta;
  format: PhotostripFormatMeta;
  styling: VisualStylingMeta;
  combinationKey: string;
}

export function resolveDesignTokens(config: DesignConfig): ResolvedDesignTokens {
  const theme = WEBSITE_THEMES[config.website_theme] ?? WEBSITE_THEMES.darkroom;
  const format =
    PHOTOSTRIP_FORMATS[config.photostrip_format] ?? PHOTOSTRIP_FORMATS.classic;
  const styling =
    VISUAL_STYLINGS[config.visual_styling] ?? VISUAL_STYLINGS.subtle_elegant;

  return {
    config: {
      website_theme: theme.id,
      photostrip_format: format.id,
      visual_styling: styling.id,
      caption: (config.caption ?? "").slice(0, 60),
    },
    theme,
    format,
    styling,
    combinationKey: `${theme.id}:${format.id}:${styling.id}`,
  };
}

export const ALL_WEBSITE_THEMES = Object.values(WEBSITE_THEMES);
export const ALL_PHOTOSTRIP_FORMATS = Object.values(PHOTOSTRIP_FORMATS);
export const ALL_VISUAL_STYLINGS = Object.values(VISUAL_STYLINGS);
