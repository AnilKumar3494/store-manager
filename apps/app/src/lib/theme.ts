import { Platform, StyleSheet } from 'react-native';

/**
 * THE one place for colours, sizes and shared styles.
 * Every size is written in rem (1rem = REM px) and converted by rem().
 * To scale the whole app, change REM. React Native has no CSS units, so rem()/em() give px numbers.
 */
export const REM = 16;
/** rem -> px */
export const rem = (n: number) => n * REM;
/** em -> px, relative to a font size given in rem (e.g. em(0.5, font.md)) */
export const em = (n: number, fontRem: number) => n * rem(fontRem);

export const colors = {
  bg: '#F3F5F0',
  card: '#FFFFFF',
  text: '#1B2A22',
  muted: '#667269',
  primary: '#1F6B4F',
  primaryDark: '#154A37',
  accent: '#C98A0B',
  danger: '#B3261E',
  dangerSoft: '#FDF3F2', // behind a field the last save was refused for
  overlay: 'rgba(0,0,0,0.35)', // behind a small window over a screen
  warn: '#B26A00',
  warnSoft: '#FBEBCF', // behind caution text and badges
  ok: '#1E7B4B',
  info: '#255A8F',
  border: '#DCE2D8',
  chip: '#E6EDE7',
  rowAlt: '#F8FAF6',
  detail: '#F1F6F2',
  white: '#FFFFFF',
  placeholder: '#9AA59D',
  sidebarMuted: '#B9D3C7',
  sidebarActive: '#FFFFFF22',
};

/**
 * Chart colours. series: one per slice / bar / line, always handed out in this order (never cycled; a 9th item
 * is folded into "Others"), so the same item keeps its colour between Pie and Bar. Checked for colour-blind
 * separation (dataviz reference palette). Names and values are written in text colours, never in the series colour.
 */
export const chartColors = {
  series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  others: '#9AA59D',
  grid: '#E4E9E1',
  axis: '#B7C0B4',
  gap: '#FFFFFF', // the thin line between slices and around marks
};

/** Font for text drawn inside charts (svg text falls back to a serif font in browsers). */
export const chartFont = Platform.OS === 'web' ? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' : undefined;

/** Font sizes (rem) */
export const font = { xs: 0.75, sm: 0.8125, md: 0.9375, lg: 1.375, xl: 1.625 };
/** Spacing (rem) */
export const space = { xs: 0.25, sm: 0.5, md: 0.75, lg: 1, xl: 1.5, page: 6 };
/** Corner radii (rem) */
export const radius = { sm: 0.5, md: 0.625, pill: 1.25 };
/** Fixed component sizes (rem) */
export const size = {
  control: 2.5, input: 2.625, modal: 28, sidebar: 14.5, sidebarSlim: 11.5, contentMax: 73.75,
  statMin: 8.75, statBasis: 9.375, fieldBasis: 13.75, tabIndicator: 0.1875, multiline: 4.5,
  colMin: 5, cardMin: 16, photo: 7, detailName: 8, detailNameLong: 16,
  reportCard: 20, metricBasis: 4.25, meter: 0.375,
  // tiles holding money (₹12,97,758.58) need more room than a quantity
  statWideMin: 11.5, metricWideBasis: 6.5,
  loginCard: 24, // the sign-in box
  changeLabel: 6, // the label column of a change row ("Quantity")
};
/** Chart sizes (rem). chartMin: narrowest chart card, so two sit side by side only when both have room. */
export const chart = {
  min: 20, pie: 13, height: 13, axisLeft: 3, axisBottom: 1.5, padTop: 0.75, padRight: 0.5,
  barGap: 0.125, barMax: 4, barRadius: 0.25, line: 0.125, dot: 0.25, dotOn: 0.375, gap: 0.125, swatch: 0.75, tick: 0.6875,
};
/** Layout switches to sidebar at this width (px) */
export const BREAKPOINT = rem(48);
/** Below this width (px) the sidebar is slim, to leave tablets more room */
export const BREAKPOINT_FULL = rem(64);

/** Shared styles. Components pick from here instead of defining sizes inline. */
export const styles = StyleSheet.create({
  // generic
  row: { flexDirection: 'row' },
  fill: { flex: 1 },
  // text
  text: { color: colors.text, fontSize: rem(font.md) },
  // card
  card: {
    backgroundColor: colors.card, borderRadius: rem(radius.md), padding: rem(space.lg),
    borderWidth: 1, borderColor: colors.border, gap: rem(0.125),
  },
  cardFlush: { padding: 0, overflow: 'hidden' },
  // screen
  screenScroll: { flex: 1 },
  screenContent: { padding: rem(space.lg), paddingBottom: rem(space.page), alignItems: 'center' },
  screenContentWide: { padding: rem(space.xl) },
  screenInner: { width: '100%', maxWidth: rem(size.contentMax), gap: rem(space.lg) },
  screenHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: rem(space.sm) },
  screenTitleBox: { flexShrink: 1 },
  screenActions: { flexDirection: 'row', gap: rem(space.sm), flexWrap: 'wrap' },
  // button
  btn: {
    borderRadius: rem(radius.sm), alignItems: 'center', justifyContent: 'center', minHeight: rem(size.control),
    paddingVertical: rem(0.6875), paddingHorizontal: rem(1.125),
  },
  btnSmall: { paddingVertical: rem(0.4375), paddingHorizontal: rem(space.md) },
  btnGhost: { borderWidth: 1, borderColor: colors.primary },
  btnCaution: { borderWidth: 1, borderColor: colors.warn },
  // a link inside a line of text
  link: { color: colors.primary, fontWeight: '700', textDecorationLine: 'underline' },
  btnLabel: { fontWeight: '600', fontSize: rem(font.md) },
  btnLabelSmall: { fontSize: rem(font.sm) },
  // badge
  badge: { borderRadius: rem(radius.pill), paddingHorizontal: rem(0.625), paddingVertical: rem(0.1875), alignSelf: 'flex-start' },
  badgeLabel: { fontSize: rem(font.xs), fontWeight: '700' },
  // banner
  banner: { borderRadius: rem(radius.md), padding: rem(space.md), gap: rem(space.sm) },
  bannerLabel: { fontWeight: '600' },
  // stat
  stat: { flexGrow: 1, flexBasis: rem(size.statBasis), minWidth: rem(size.statMin) },
  statWide: { flexBasis: rem(size.statWideMin), minWidth: rem(size.statWideMin) },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: rem(space.md) },
  // a figure never wraps: in browsers it stays on one line (oneLine) and its tile grows to fit it (fitFigure);
  // phones shrink the font instead (Txt oneLine), as they have no such CSS
  oneLine: (Platform.OS === 'web' ? { whiteSpace: 'nowrap' } : {}) as any,
  fitFigure: (Platform.OS === 'web' ? { minWidth: 'min-content' } : {}) as any,
  // chips
  chips: { gap: rem(space.sm) },
  chip: { backgroundColor: colors.chip, paddingHorizontal: rem(0.875), paddingVertical: rem(space.sm), borderRadius: rem(radius.pill) },
  chipActive: { backgroundColor: colors.primary },
  chipLabel: { fontWeight: '600' },
  // main tabs of a screen (above its chips): underlined labels on a bottom rule
  screenTabs: { flexDirection: 'row', gap: rem(space.xl), borderBottomWidth: 1, borderBottomColor: colors.border },
  screenTab: { paddingVertical: rem(space.sm), borderBottomWidth: rem(size.tabIndicator), borderBottomColor: 'transparent', marginBottom: -1 },
  screenTabActive: { borderBottomColor: colors.primary },
  screenTabLabel: { fontSize: rem(font.md), fontWeight: '600', color: colors.muted },
  screenTabLabelActive: { color: colors.primary },
  // chips used as a form field: they wrap, and line up with the inputs beside them
  chipField: { flexDirection: 'row', flexWrap: 'wrap', gap: rem(space.sm), minHeight: rem(size.input), alignItems: 'center' },
  // table / list
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: rem(0.6875), paddingHorizontal: rem(space.lg), gap: rem(space.md) },
  trHead: { backgroundColor: colors.primary },
  cellStart: { alignItems: 'flex-start' },
  cellEnd: { alignItems: 'flex-end' },
  cardList: { gap: rem(space.sm) },
  // cards side by side: each cell is a share of the row, the spacing is half a gap on every side
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', margin: -rem(space.sm) / 2 },
  cardCell: { padding: rem(space.sm) / 2 },
  cardTitle: { marginBottom: rem(space.xs) },
  // label and value line up on their first line of text (a button's label too)
  cardLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: rem(space.md), paddingVertical: rem(0.125) },
  cardValue: { flexShrink: 1, alignItems: 'flex-end' },
  loader: { margin: rem(space.xl) },
  // under a list that loads a page at a time: "Showing 50 of 732" and the Load More button
  moreRows: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: rem(space.md), paddingVertical: rem(space.sm) },
  // what opens under a row: in the table a tinted band, in a card a section below a line
  trDetail: {
    paddingVertical: rem(space.md), paddingHorizontal: rem(space.xl), gap: rem(space.sm),
    backgroundColor: colors.detail, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border,
  },
  cardDetail: { marginTop: rem(space.sm), paddingTop: rem(space.sm), gap: rem(space.sm), borderTopWidth: 1, borderColor: colors.border },
  // one line of a breakdown: name on the left, quantity (and a small button) on the right.
  // The line wraps: when the name and the value do not fit side by side (phones), the value drops to
  // its own row, at the right. detailNameLong is for long names followed by a quantity and a button.
  detailLine: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: rem(space.md), rowGap: rem(space.xs),
    paddingVertical: rem(space.sm), borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  detailName: { flexGrow: 1, flexShrink: 1, flexBasis: rem(size.detailName) },
  detailNameLong: { flexBasis: rem(size.detailNameLong) },
  detailValue: { flexDirection: 'row', alignItems: 'center', gap: rem(space.md), marginLeft: 'auto' },
  // a list to pick one line from (form field type 'list')
  pickList: { gap: rem(space.xs) },
  pickLine: {
    flexDirection: 'row', alignItems: 'center', gap: rem(space.md), minHeight: rem(size.input),
    paddingVertical: rem(space.sm), paddingHorizontal: rem(space.md),
    borderWidth: 1, borderColor: colors.border, borderRadius: rem(radius.sm), backgroundColor: colors.white,
  },
  pickLineOn: { borderColor: colors.primary, backgroundColor: colors.chip },
  pickName: { flex: 1 },
  pickOn: { fontWeight: '700' },
  // key / value
  kv: {
    flexDirection: 'row', justifyContent: 'space-between', gap: rem(space.md), paddingVertical: rem(0.3125),
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  // input
  field: { gap: rem(space.xs), flexGrow: 1, flexBasis: rem(size.fieldBasis) },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: rem(radius.sm), paddingHorizontal: rem(space.md),
    paddingVertical: rem(0.625), fontSize: rem(font.md), color: colors.text, backgroundColor: colors.white,
    minHeight: rem(size.input),
  },
  // small window over a screen (e.g. adding a master item from a form)
  modalBack: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: rem(space.lg) },
  modalBox: { width: '100%', maxWidth: rem(size.modal) },
  // a field the last save was refused for: red border (thicker, so it shows without colour too) and red message
  inputBad: { borderColor: colors.danger, borderWidth: 2, backgroundColor: colors.dangerSoft },
  fieldError: { color: colors.danger, fontSize: rem(font.xs), fontWeight: '700' },
  fieldWarn: { color: colors.warn, fontSize: rem(font.xs), fontWeight: '700' },
  // how much there is, under a quantity field: a coloured pill, amount bold (StockPill)
  stockPill: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', alignSelf: 'flex-start', columnGap: rem(space.sm),
    borderRadius: rem(radius.pill), paddingVertical: rem(space.xs), paddingHorizontal: rem(space.md),
  },
  stockPillCompact: { alignSelf: 'center', paddingHorizontal: rem(0.625) },
  stockPillLabel: { fontSize: rem(font.md), fontWeight: '700' },
  stockPillDetail: { fontSize: rem(font.sm), fontWeight: '600' },
  // a product's name block in Master data: name, pills, "Made from"
  productName: { gap: rem(space.xs) },
  // what a change sent for review would do (ChangeSummary): boxes per item, a "label: was → now" row per change
  changeList: { gap: rem(space.sm) },
  changeBox: { borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: rem(space.md), gap: rem(space.xs) },
  changeSection: { gap: rem(space.xs) },
  changeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: rem(space.sm), rowGap: rem(space.xs) },
  changeLabel: { minWidth: rem(size.changeLabel) },
  changeOld: { textDecorationLine: 'line-through' },
  // the activity log (dev-activity-log): what was done (verb + linked name, kind and summary) and one entry in a History section
  activityWhat: { gap: rem(space.xs) },
  activityEntry: { gap: rem(space.xs), paddingVertical: rem(space.sm), borderTopWidth: 1, borderColor: colors.border },
  activityFilters: { gap: rem(space.sm) },
  // one change request on the Approvals screen
  reviewCard: { gap: rem(space.md) },
  // the reason, shown as a quote
  reviewReason: { borderLeftWidth: 3, borderLeftColor: colors.warn, backgroundColor: colors.warnSoft, paddingVertical: rem(space.sm), paddingHorizontal: rem(space.md), borderRadius: rem(radius.sm) },
  reviewActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: rem(space.sm) },
  // the title takes the room left and wraps inside it, so the status badge stays at the top right
  reviewHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: rem(space.sm) },
  reviewTitle: { flex: 1, minWidth: 0 },
  dateRange: { flexDirection: 'row', gap: rem(space.sm), flexWrap: 'wrap' },
  inputMultiline: { minHeight: rem(size.multiline), textAlignVertical: 'top' },
  // form
  formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: rem(space.md) },
  fieldWide: { flexBasis: '100%' },
  // two fields kept together: a row of four breaks into two rows of two, never three and one
  formPair: {
    flexDirection: 'row', flexWrap: 'wrap', gap: rem(space.md), flexGrow: 1, flexShrink: 1,
    flexBasis: rem(size.fieldBasis * 2 + space.md), maxWidth: '100%',
  },
  formCard: { gap: rem(space.md) },
  // one line of a sale (a product with its quantity and rate), boxed so the lines stay apart
  saleLine: { borderWidth: 1, borderColor: colors.border, borderRadius: rem(radius.md), padding: rem(space.md), gap: rem(space.md), backgroundColor: colors.rowAlt },
  // a payment's title row ("Payment 1" ... Remove) on the new-sale form
  payHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: rem(space.sm), flexWrap: 'wrap' },
  sectionTitle: { marginTop: rem(space.md) },
  // a section that folds away (Collapsible): the title row is the button, the summary sits at its right when closed
  collapse: { gap: rem(space.md) },
  collapseHead: { flexDirection: 'row', alignItems: 'center', gap: rem(space.sm) },
  collapseToggle: {
    flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
    columnGap: rem(space.md), rowGap: rem(space.xs), minHeight: rem(size.control),
  },
  collapseSummary: { flexShrink: 1, textAlign: 'right' },
  // photos (invoice pictures)
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: rem(space.md) },
  photoBox: { width: rem(size.photo), gap: rem(space.xs) },
  photo: {
    width: rem(size.photo), height: rem(size.photo), borderRadius: rem(radius.sm),
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.chip,
  },
  // picker fields (date, time, select)
  pickerBox: {
    borderWidth: 1, borderColor: colors.border, borderRadius: rem(radius.sm), backgroundColor: colors.white,
    minHeight: rem(size.input), justifyContent: 'center', overflow: 'hidden',
  },
  pickerPad: { paddingHorizontal: rem(space.md) },
  pickerNative: { color: colors.text },
  pickerActions: { flexDirection: 'row', gap: rem(space.sm), justifyContent: 'flex-end' },
  // a time field with its "Now" button beside it
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: rem(space.sm) },
  // charts (lib/charts.tsx): cards wrap, one per row on phones, two or more on wide screens
  chartGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: rem(space.lg) },
  chartCard: { flexGrow: 1, flexShrink: 1, flexBasis: rem(chart.min), gap: rem(space.md) },
  chartCardWide: { flexBasis: '100%' },
  chartHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: rem(space.sm) },
  chartBox: { width: '100%', alignItems: 'center' },
  chartSvg: { pointerEvents: 'none' }, // taps go to the Pressable around the chart (see lib/charts.tsx)
  chartSwitch: { flexDirection: 'row', gap: rem(space.xs) },
  chartSwitchBtn: { backgroundColor: colors.chip, paddingHorizontal: rem(space.md), paddingVertical: rem(space.xs), borderRadius: rem(radius.pill) },
  chartPicked: { paddingVertical: rem(space.xs) },
  legend: { gap: rem(space.xs) },
  legendLine: {
    flexDirection: 'row', alignItems: 'center', gap: rem(space.sm), paddingVertical: rem(space.xs),
    paddingHorizontal: rem(space.xs), borderRadius: rem(radius.sm),
  },
  legendLineOn: { backgroundColor: colors.chip },
  legendSwatch: { width: rem(chart.swatch), height: rem(chart.swatch), borderRadius: rem(chart.swatch) / 2 },
  legendName: { flex: 1 },
  // report cards (Reports screen): a head line, small figure tiles, a share bar, badges that point things out
  reportCard: { flexGrow: 1, gap: rem(space.sm) },
  // a section of the Daily Closing day page (dev-daily-closing): a card with its title, note, figures and folded lists
  closingSection: { gap: rem(space.md) },
  reportCardPressed: { opacity: 0.85 },
  reportHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: rem(space.sm) },
  reportMeta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: rem(space.xs) },
  metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: rem(space.sm) },
  metric: {
    flexGrow: 1, flexBasis: rem(size.metricBasis), backgroundColor: colors.rowAlt, borderRadius: rem(radius.sm),
    paddingVertical: rem(space.xs), paddingHorizontal: rem(space.sm),
  },
  metricStrong: { backgroundColor: colors.detail },
  metricWide: { flexBasis: rem(size.metricWideBasis) },
  // two figure tiles to a row (4 make 2 by 2, never 3 and 1)
  metricPair: { flexBasis: '40%' },
  meter: { height: rem(size.meter), borderRadius: rem(size.meter) / 2, backgroundColor: colors.chip, overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: rem(size.meter) / 2, backgroundColor: colors.primary },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: rem(space.xs) },
  // a filter shown above a list (a badge saying what it is, a button to clear it)
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: rem(space.sm) },
  // the search box above a list: as wide as a form field, the count and Clear beside it
  searchInput: { minWidth: rem(size.fieldBasis) },
  reportFoot: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingTop: rem(space.sm), gap: rem(space.xs) },
  // app shell
  shellWide: { flex: 1, flexDirection: 'row', backgroundColor: colors.bg },
  sidebar: { width: rem(size.sidebar), backgroundColor: colors.primaryDark, padding: rem(space.lg), gap: rem(space.xs) },
  sidebarSlim: { width: rem(size.sidebarSlim), padding: rem(space.md) },
  sidebarSub: { marginBottom: rem(space.lg) },
  sidebarItem: { paddingVertical: rem(0.625), paddingHorizontal: rem(space.md), borderRadius: rem(radius.sm) },
  sidebarItemActive: { backgroundColor: colors.sidebarActive },
  // the admin's notification bell under "Store Admin" (dev-notifications): label and count pill
  bell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: rem(space.sm),
    paddingVertical: rem(space.sm), paddingHorizontal: rem(space.md), borderRadius: rem(radius.sm), marginBottom: rem(space.md),
    borderWidth: 1, borderColor: colors.sidebarMuted },
  bellCount: { minWidth: rem(1.5), paddingHorizontal: rem(space.xs), paddingVertical: rem(0.125), borderRadius: rem(radius.pill),
    backgroundColor: colors.warnSoft, alignItems: 'center' },
  // one notification card: title and detail at the left, the time and buttons under them
  noteCard: { gap: rem(space.sm) },
  noteHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: rem(space.sm) },
  noteText: { flex: 1, minWidth: 0, gap: rem(space.xs) },
  shellPhone: { flex: 1, backgroundColor: colors.bg },
  tabBar: { flexDirection: 'row', backgroundColor: colors.white, borderTopWidth: 1, borderColor: colors.border },
  tab: {
    flex: 1, alignItems: 'center', paddingVertical: rem(0.8125),
    borderTopWidth: rem(size.tabIndicator), borderColor: 'transparent',
  },
  tabActive: { borderColor: colors.primary },

  // Finished goods by batch and the trace views (lib/fgLots.tsx): one block per batch or lot, separated by a rule;
  // what it came from (or went to) indented under it with a line at the left
  traceBlock: { gap: rem(space.xs), paddingTop: rem(space.sm), borderTopWidth: 1, borderTopColor: colors.border },
  traceIndent: { marginLeft: rem(space.sm), paddingLeft: rem(space.md), borderLeftWidth: 2, borderLeftColor: colors.border, gap: rem(space.xs) },
  traceHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: rem(space.sm) },
  // extra source lots of a batch: each lot with its kg, a boxed line like a sale item
  extraLot: { borderWidth: 1, borderColor: colors.border, borderRadius: rem(radius.md), padding: rem(space.md), gap: rem(space.sm), backgroundColor: colors.rowAlt },
  // logins (dev-logins)
  loginPage: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: rem(space.lg) },
  loginCard: { width: '100%', maxWidth: rem(size.loginCard), gap: rem(space.md) },
  sidebarUser: { marginTop: 'auto', paddingTop: rem(space.md), borderTopWidth: 1, borderTopColor: colors.sidebarMuted, gap: rem(space.xs) },
  sidebarLink: { paddingVertical: rem(space.xs) },
});

/**
 * Plain CSS for the browser's own <input type="date|time"> (web only).
 * These are real DOM elements, so they take CSS names, not React Native style names.
 */
export const webControl = {
  boxSizing: 'border-box', width: '100%', minHeight: rem(size.input),
  border: `1px solid ${colors.border}`, borderRadius: rem(radius.sm),
  padding: `${rem(space.sm)}px ${rem(space.md)}px`,
  fontSize: rem(font.md), fontFamily: 'inherit', color: colors.text, backgroundColor: colors.white,
} as const;
