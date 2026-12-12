/**
 * 流光皮肤 / Flow skin — Client 实现。
 *
 * 做四件事：
 *   1. 用一个属性 html[data-flow-skin="on"] 统管一切，样式全部走 CSS（含 --dsw-alias-* 变量覆盖），
 *      不向任何主题服务抢 setTheme，也不写行内 !important；
 *   2. 把应用里写死的实色面板在运行时改成三档玻璃（只在皮肤开着时生效，关掉清干净）；
 *   3. 在应用根布局里铺一层 WebGL 流动光场，让半透明的面板下面透出亮蓝色流光；
 *   4. 在「设置 → 通用」注册一组外观卡（官方槽位 settings.general.item）。
 *      选择记在浏览器存储的 dsh_flow_pref 里：页面 origin 是 dsh-app://app，
 *      跨端口、跨重启都不变，启动第一帧就能读到。
 *
 * 不读别的插件的 DOM / 样式 / 组件源码，不改布局，不动字体。
 * 没有任何网络动作：不 fetch、不 WebSocket、不连任何服务。
 *
 * 着色器沿用同目录设计稿（deepseek-harness-tutorial-v17.html）里的 #vs / #fs，ES 3.0；
 * 只在拿不到 webgl2 时按同样的 replace 规则降级成 ES 1.0：
 *   simplex 噪声 + 两层域扭曲 fluid + 旋度 curl + 自发光 bloom + 暖白光点 + 暗角 + 流动颗粒。
 * 常量一律保持原值：SCALE 1.19 / OFFSET(-1.24,-0.48) / GRAIN .005 / VIG .38 /
 * BLOOM .61 .18 .40 / 主蓝 #204A7E / 暖白 #CEC8BB / 周期 3.0–4.2s / 15 倍速。
 * 唯一的偏离：画布整体压到 brightness(0.90)，让白玻璃面板上的白字立得住；动画速度保持原值。
 */
var pluginDef = {
	id: 'dsh-flow-skin',
	factory: (require) => {
		const STYLE_ID = 'dsh-flow-skin-style';

		// ---------------------------------------------------------------- token
		// 面板是半透明玻璃：数值越小，底下的流光透得越多。
		// 0.30 的深蓝玻璃压在 #204A7E 上，白字对比度仍在 13:1 以上。
		const TOKENS = {
			'--dsw-alias-bg-base': 'rgba(9, 15, 26, 0)',
			'--dsw-alias-bg-layer-1': 'rgba(255, 255, 255, 0.055)',
			// 气泡、输入框这些"卡面"在应用里吃的是静态中性色（#2C2C2E 一类）。
			// 换成深色半透明，才是深色玻璃面板；不换的话它们永远是实色方块。
			'--dsw-static-neutral-bluish-750': 'rgb(56, 56, 58)',
			'--dsw-static-neutral-bluish-800': 'rgb(50, 50, 52)',
			'--dsw-static-neutral-bluish-850': 'rgb(44, 44, 46)',
			'--dsw-static-neutral-bluish-900': 'rgb(38, 38, 40)',
			'--dsw-alias-bg-layer-2': 'rgba(13, 18, 28, 0.94)',
			'--dsw-alias-bg-layer-3': 'rgba(10, 16, 26, 0.90)',
			'--dsw-alias-bg-overlay': 'rgba(10, 17, 30, 0.72)',
			'--dsw-alias-bg-mask-1': 'rgba(4, 8, 14, 0.30)',
			'--dsw-alias-bg-mask-2': 'rgba(4, 8, 14, 0.48)',

			'--dsw-alias-border-l1': 'rgba(255, 255, 255, 0.10)',
			'--dsw-alias-border-l2': 'rgba(255, 255, 255, 0.16)',
			'--dsw-alias-border-l3': 'rgba(255, 255, 255, 0.20)',
			'--dsw-alias-border-l4': 'rgba(255, 255, 255, 0.26)',

			'--dsw-alias-label-primary': 'rgba(255, 255, 255, 0.96)',
			'--dsw-alias-label-secondary': 'rgba(255, 255, 255, 0.74)',
			'--dsw-alias-label-tertiary': 'rgba(255, 255, 255, 0.52)',
			'--dsw-alias-label-caption': 'rgba(255, 255, 255, 0.45)',
			'--dsw-alias-label-dimmed': 'rgba(255, 255, 255, 0.82)',

			'--dsw-alias-scrollbar-bg-l1': 'rgba(255, 255, 255, 0.16)',
			'--dsw-alias-scrollbar-bg-l2': 'rgba(255, 255, 255, 0.20)',
			'--dsw-alias-scrollbar-hover-l1': 'rgba(255, 255, 255, 0.30)',
			'--dsw-alias-scrollbar-hover-l2': 'rgba(255, 255, 255, 0.34)',

			// 选中态的模块底色：深色主题下是 #353638，浅色主题下是 #f9fafb。
			// 皮肤把文字刷成白以后，浅色底会变成白底白字，所以这个也要一起接管。
			'--dsw-alias-bg-module-platform': 'rgba(255, 255, 255, 0.10)',
			// 代码块原生是中性近黑（neutral-bluish-900），在流光上像一块黑板。
			// 换成偏蓝的玻璃，跟整体色相一致。
			'--dsw-alias-markdown-code-block': 'rgba(19, 33, 58, 0.78)',
			'--dsw-alias-markdown-code-block-banner': 'rgba(27, 45, 76, 0.85)',
			'--dsw-alias-markdown-inline-code': 'rgba(96, 137, 210, 0.20)',
			'--dsw-alias-card-fill': 'rgba(255, 255, 255, 0.07)',
			// 设置页里插件卡片（已安装/市场列表）吃的是这一对 token，原生在深色下是近黑实底，
			// 铺在流光上像一块黑砖。这里对齐「插件市场」那种浅玻璃。
			'--dsw-alias-settings-card-fill': 'rgba(255, 255, 255, 0.07)',
			'--dsw-alias-settings-card-stroke': 'rgba(255, 255, 255, 0.07)',
			'--dsw-alias-card-fill-hover': 'rgba(255, 255, 255, 0.11)',
			'--dsw-alias-hovercard-bg': 'rgba(14, 22, 36, 0.86)',
			'--dsw-alias-toast-bg': 'rgba(14, 22, 36, 0.86)',
			'--dsw-alias-tooltip-bg': 'rgba(14, 22, 36, 0.90)',
			// 悬停底：有些按钮在深色下用"提亮到接近白"来表示 hover，压成深色玻璃更统一。
			'--dsw-alias-bg-hover': 'rgba(255, 255, 255, 0.10)',
			'--dsw-alias-bg-elevated': 'rgba(14, 22, 36, 0.92)',
			'--dsw-alias-hover-bg': 'rgba(255, 255, 255, 0.10)',
			'--dsw-alias-bg-module-platform-hover': 'rgba(255, 255, 255, 0.12)',
			'--dsw-alias-switch-thumb': '#C9D4E6',

			'--dsw-alias-state-business-primary': '#8FB0F0',
			'--dsw-alias-label-deep-diving': '#A8C4F5',

			'--dsw-specific-sidebar-fill': 'rgba(255, 255, 255, 0.03)',
			'--dsw-specific-sidebar-tint': 'rgba(8, 14, 26, 0.02)',
			'--dsw-specific-sidebar-wash-top': 'rgba(90, 140, 220, 0.09)',
			'--dsw-specific-sidebar-wash-bottom': 'rgba(60, 90, 160, 0.05)',
			'--dsw-specific-sidebar-nav-item-active': 'rgba(143, 176, 240, 0.18)',
			'--dsw-specific-sidebar-glass-fill': 'rgba(255, 255, 255, 0.12)',
			'--dsw-specific-sidebar-glass-hover': 'rgba(255, 255, 255, 0.20)',
		};

		// ------------------------------------------------------------------ css
		// WebGL 起不来时用的底图：同一套配色。
		const FALLBACK_BG =
			'radial-gradient(120% 120% at 32% 20%, #204A7E 0%, #0E1B2E 46%, #05080F 100%),' +
			'radial-gradient(80% 80% at 76% 26%, rgba(206,200,187,0.18) 0%, rgba(4,6,11,0) 60%),' +
			'#04060B';

		const CSS = `
/* 只有皮肤被明确选中时才接管底色；切到浅色/深色时这几条全部失效，界面回到原生 */
/* 皮肤本身是深色方案：声明 color-scheme，让滚动条、原生控件、选区这些
   浏览器自带的部分跟着变深，不依赖应用当前是浅色还是深色。 */
html[data-flow-skin="on"] { background-color: #05080F; color-scheme: dark; }
/* 关键：底色变量自己钉住，而且用 !important 写在 CSS 里。
   宿主和其它主题插件都会写这批 token，谁后写谁赢；我们只要比它们的特异度高就稳，
   所以下面另外生成一份 html:root[data-flow-skin="on"] 的规则（特异度 0,2,1）。 */
html[data-flow-skin="on"],
html[data-flow-skin="on"] body,
html[data-flow-skin="on"] #root > div { --dsw-alias-bg-base: rgba(9, 15, 26, 0) !important; }
html[data-flow-skin="on"] body { background-color: transparent !important; }
/* 皮肤未选中时兜一层底色：这个构建在运行时切主题时窗口底是透明的，
   不兜的话浅色/深色都会露出窗口本身的黑色。这里直接用当前主题的底色。 */
html[data-flow-skin="off"] body { background-color: var(--dsw-alias-bg-base) !important; }

/* 满窗铺满。关键是不用负 z-index：负 z-index 的全屏图层会把 macOS 的
   标题栏拖动区一起盖掉，改成 0，图层就退到内容后面。 */
#dsh-flow-fallback {
	position: fixed; inset: 0; z-index: 0; pointer-events: none;
	background-repeat: no-repeat;
}

/* 输入框玻璃面板。
   DSH 的 composer 是一张 [data-composer-card] 卡片（内部是 contenteditable，不是 textarea），
   原生背景是 --dsw-specific-input-major 的不透明实色。这里改成真正的毛玻璃：
   · 半透明深蓝填充（轻一点，让背后流光透出来）
   · 只做 2px 的极轻模糊：够看出是玻璃，又不把背后的流光糊成一片死灰
   · 上沿一道 1px 高光 + 一圈极淡的白色内描边，不再投外部阴影（用户明确要无阴影）
   只在这一张卡上做模糊：它面积有限、只有一个元素，是整机唯一值得花这个代价的地方。 */
/* 输入卡的玻璃必须放在 ::before 上，不能放在卡片自己身上。
   带 backdrop-filter 的元素会成为它后代的 backdrop root。生图插件那个模型下拉就渲染在
   卡片内部，卡片一旦自己有 blur，下拉的 backdrop-filter 只能采样卡片内部，表现出来就是
   「没模糊、背后文字直接透」。搬到伪元素后卡片本体不再是 backdrop root。
   isolation 让 z-index:-1 的伪元素仍留在卡片自己的层里，不会掉到页面背景下面。 */
html[data-flow-skin="on"] [data-composer-card] {
	background: transparent !important;
	background-image: none !important;
	-webkit-backdrop-filter: none !important;
	backdrop-filter: none !important;
	box-shadow: none !important;
	position: relative !important;
	isolation: isolate !important;
}
html[data-flow-skin="on"] [data-composer-card]::before {
	content: '';
	position: absolute;
	inset: 0;
	z-index: -1;
	pointer-events: none;
	border-radius: inherit;
	background-color: rgba(255, 255, 255, 0.08);
	background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.06) 0%, rgba(255, 255, 255, 0.01) 100%);
	-webkit-backdrop-filter: blur(8px);
	backdrop-filter: blur(8px);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.14),
		inset 0 0 0 1px rgba(255, 255, 255, 0.07);
}
/* 左下角那个加号（打开命令菜单）。原生底是 --dsw-specific-selector，深色实心，
   在玻璃卡片里只剩它一块黑，很跳。玻璃 pass 又跳过了整张卡片的子树，所以单独给一条。
   用 :has 之外的稳定抓手：它是卡片里唯一带 aria-haspopup="listbox" 的按钮。 */
html[data-flow-skin="on"] [data-composer-card] button[aria-haspopup="listbox"] {
	background: rgba(255, 255, 255, 0.10) !important;
	color: var(--dsw-alias-label-primary) !important;
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06) !important;
}
html[data-flow-skin="on"] [data-composer-card] button[aria-haspopup="listbox"]:hover:not(:disabled) {
	background: rgba(255, 255, 255, 0.18) !important;
}
/* 左下角「更多」账号菜单的底材。实测它和模型浮层共用同一个 _material_ 层，
   参数完全一样（rgba(48,49,54,0.64) + blur(40px) saturate(1.5)）。
   看着"实"是因为它背后是左栏底部的深色区，40px 模糊采样不到亮流光。
   所以只把这个菜单的底材压淡一点，模型浮层不动。
   排除 _menu_ 是为了跳过模型浮层（它的类名带 _menu_，这个菜单带 _list_）。 */
html[data-flow-skin="on"] [role="menu"]:not([class*="_menu_"]) [class*="_material_"]:has(> [class*="_list_"]) {
	background-color: rgba(48, 49, 54, 0.10) !important;
	-webkit-backdrop-filter: blur(10px) saturate(150%);
	backdrop-filter: blur(10px) saturate(150%);
}

/* 确认类浮层（「重启 DSH Desktop」这种）不在这里写死。
   它确实带 role="dialog"，但之前给这类浮层统一的 0.94 实底恰好就是它一直不透明的原因。
   现在由 JS 打 data-flow-layer="1" 标记，交给下面那条「…」菜单同款玻璃。 */

/* 标题栏上挂的确认浮层（「重启 DSH Desktop」）没有类名，靠 CSS 定位贴在
   headerUtilities 里，select 不到。玻璃扫描遇到 z-index >= 1000 的浮层会跳过并打上
   data-flow-layer="1"，这里给这个标记套「…」菜单那套 48,49,54 玻璃参数。
   引用文字（输入框里那个「「…」」）悬停弹出的全文面板也走这一组：
   它同样是盖在内容上的小卡片，用的是同一套玻璃，不该显得比周围更黑。
   侧栏的会话悬停卡（内容根带 _hoverContent）也在这里直接命中。
   这些一律由 CSS 静态命中，不走运行时改写：运行时要等下一次重排才动手，
   第一帧是元素自己的底色，第二帧才变成玻璃，看到的就是闪一下；
   而且按"位置 + 面积"批量刷会连文件预览那种大面板一起误伤。 */
html[data-flow-skin="on"] div:has(> [data-quote-popover]),
html[data-flow-skin="on"] div:has(> [class*="_hoverContent"]),
html[data-flow-skin="on"] [role="dialog"]:not([data-shortcut-modal]),
html[data-flow-skin="on"] [data-flow-layer="1"] {
	background-color: rgba(48, 49, 54, 0.64) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(40px) saturate(150%) !important;
	backdrop-filter: blur(40px) saturate(150%) !important;
	border: 0 !important;
	border-radius: 16px !important;
	box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.2), 0 3px 8px rgba(0, 0, 0, 0.04), 0 1px 1px rgba(0, 0, 0, 0.05) !important;
}

/* 插件市场页自己那两条吸顶栏（标题行 _head 和分类行 _cats）。
   它们把底色写成 var(--dsw-alias-bg-base)，而皮肤把这个变量设成全透明——
   皮肤里全透明是对的（流光要从底下透上来），但吸顶栏必须挡住下面滚过的内容，
   于是卡片就从上边透出来了。这两条按浮层那一档给底色和模糊。 */
html[data-flow-skin="on"] [data-dsh-market-root] [class*="_head"],
html[data-flow-skin="on"] [data-dsh-market-root] [class*="_cats"] {
	background-color: rgba(11, 17, 28, 0.78) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(24px);
	backdrop-filter: blur(24px);
}

/* 分类胶囊用的是 DSH 基础组件 Pill（带 data-chip="1"），不是市场的类名。
   它在深色主题下的底是实心深灰，单独提出来按白 8% 处理。 */
html[data-flow-skin="on"] [data-chip="1"] {
	background-color: rgba(255, 255, 255, 0.08) !important;
	border-color: rgba(255, 255, 255, 0.08) !important;
}

/* 标签行的选中态不是标签自己画的，是 tablist 里一个 absolute 的滑动指示条
   （_indicator_xxx，rgba(10,16,26,0.9) 的深黑）。统一成模型浮层那套深灰玻璃。 */
html[data-flow-skin="on"] [role="tablist"] > [class*="indicator"] {
  background-color: rgba(48, 49, 54, 0.64) !important;
  background-image: none !important;
  -webkit-backdrop-filter: blur(40px) saturate(150%) !important;
  backdrop-filter: blur(40px) saturate(150%) !important;
  box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.2), 0 3px 8px rgba(0, 0, 0, 0.04), 0 1px 1px rgba(0, 0, 0, 0.05) !important;
}

/* 按 Shift 移鼠标时 Chromium 把这次交互判成键盘，给元素画一圈 focus-visible 描边。
   原生那圈是纯黑，换成颜色会出现黑底叠蓝框的难看效果，所以直接去掉这圈描边。
   键盘 Tab 时的焦点提示由组件自己的 :focus-visible 样式承担（标签是底部横线）。 */
html[data-flow-skin="on"] [role="tab"]:focus-visible,
html[data-flow-skin="on"] button:focus-visible {
  outline: none !important;
  outline-offset: 0 !important;
}

/* 设置面板（800x800 那个大浮层）。原生吃 --dsw-alias-bg-layer-2，
   皮肤把它钉在 94% 不透明，所以整块是实心的。
   做法和输入框一致：面板本体透明，玻璃挂到 ::before 上。
   这样面板自己不会变成 backdrop 根，内部下拉菜单的模糊不受牵连；
   上一版直接把 backdrop-filter 加在面板上，切主题时出过字变黑的问题。 */
html[data-flow-skin="on"] [data-shortcut-modal="settings"] {
	background-color: transparent !important;
	isolation: isolate;
}
html[data-flow-skin="on"] [data-shortcut-modal="settings"]::before {
	content: "";
	position: absolute;
	inset: 0;
	z-index: -1;
	pointer-events: none;
	border-radius: inherit;
	background-color: rgba(13, 18, 28, 0.72);
	-webkit-backdrop-filter: blur(16px) saturate(130%);
	backdrop-filter: blur(16px) saturate(130%);
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}

/* 字号框的底色挂在包着文字节点的那一层容器上（文字节点自己是 _value、透明）。
   从 _value 反查它的父层，比从 input 反查更贴近实际结构。 */
html[data-flow-skin="on"] [data-shortcut-modal="settings"] div:has(> [class*="_value"]) {
	background-color: rgba(255, 255, 255, 0.16) !important;
	background-image: none !important;
}

/* 字号那个数字输入框。底色不在 input 自己身上，在包着它的那一层，
   原来是 rgb(50,50,52) 的实底。用 :has 从 input 反查它的容器。 */

/* 设置面板里的普通实底按钮（编辑快捷键这类）。它们和下拉一样，
   面板隐藏时尺寸为 0 会被玻璃扫描跳过，之后打开面板又没有节点增删，
   所以永远轮不到。按类名单独补，描边按钮（outline）保持原样。 */
html[data-flow-skin="on"] [data-shortcut-modal="settings"] button[class*="_button"]:not([class*="_outline"]) {
	background-color: rgba(255, 255, 255, 0.16) !important;
	background-image: none !important;
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.10) !important;
}

/* 设置面板里的下拉选择器（权限、语言、字号、工作步骤那几个）。
   它们是常驻 DOM 的按钮，面板打开时没有插入节点，玻璃扫描的
   MutationObserver 收不到信号，所以一直没被处理，还是 rgb(50,50,52) 的实底。
   按组件类名单独补一条，底色和输入框底部的同类控件对齐。 */
html[data-flow-skin="on"] [data-shortcut-modal="settings"] [class*="_selector"] {
	background-color: rgba(255, 255, 255, 0.16) !important;
	background-image: none !important;
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.10) !important;
}


/* 轨迹页：和对话页同一套材质——白雾 + 模糊 + 浅色字。
   不铺实色块（在流动的背景上会露出硬的矩形边），只用 7% 的白提一点对比，
   剩下靠 backdrop-filter 把背后的流光糊开，文字用白色，
   和气泡、面板、侧栏是同一个观感。
   语义变量在容器上重新声明一遍，页内的文字/描边/hover 一起跟着走。 */
html[data-flow-skin="on"] [data-trajectory-scroll] {
	--dsw-alias-bg-layer-1: rgba(255, 255, 255, 0);
	--dsw-alias-bg-layer-2: rgba(12, 18, 30, 0.62);
	--dsw-alias-label-primary: rgba(255, 255, 255, 0.96);
	--dsw-alias-label-secondary: rgba(255, 255, 255, 0.74);
	--dsw-alias-label-tertiary: rgba(255, 255, 255, 0.52);
	--dsw-alias-label-caption: rgba(255, 255, 255, 0.45);
	--dsw-alias-label-dimmed: rgba(255, 255, 255, 0.82);
	--dsw-alias-border-l1: rgba(255, 255, 255, 0.10);
	--dsw-alias-border-l2: rgba(255, 255, 255, 0.16);
	--dsw-alias-border-l3: rgba(255, 255, 255, 0.20);
	--dsw-alias-border-l4: rgba(255, 255, 255, 0.26);
	--dsw-alias-interactive-bg-hover: rgba(255, 255, 255, 0.08);
	--dsw-alias-interactive-bg-active: rgba(255, 255, 255, 0.12);
	--dsw-alias-markdown-inline-code: rgba(255, 255, 255, 0.12);
}

/* 轨迹页的步骤行：原生底色吃 --dsw-alias-bg-layer-1，上面已经压到全透明（白 0%）。
   行本身也不加底色，只留 40px 模糊把底下流动的亮斑散开，
   不加内描边——描边会画出一圈能看见的框线，把「玻璃」变成「卡片」。 */
html[data-flow-skin="on"] [data-trajectory-scroll] [data-trajectory-row-key] {
	background-color: rgba(255, 255, 255, 0) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(40px);
	backdrop-filter: blur(40px);
	box-shadow: none !important;
}

/* 轨迹页顶部那块汇总区（时长 / 日轮次 / 日调用 / 搜索）和行用同一套玻璃。 */
html[data-flow-skin="on"] [data-trajectory-scroll] [data-summary-scroll-region] {
	background-color: rgba(255, 255, 255, 0) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(40px);
	backdrop-filter: blur(40px);
	box-shadow: none !important;
}

/* 上面这块汇总区、左边的「输入 / 模型 / 工具」标签列、下面的表格主体，
   各自都有底色和描边，凑在一起就是一块块的补丁。统一成同一个深色，
   并把各自的描边和阴影去掉，看着才是一整块面板。 */
html[data-flow-skin="on"] [data-trajectory-scroll] [class*="_kindSlot"],
html[data-flow-skin="on"] [data-trajectory-scroll] [class*="_kindTag"],
html[data-flow-skin="on"] [data-trajectory-scroll] [class*="_tablePane"],
html[data-flow-skin="on"] [data-trajectory-scroll] [class*="_split"],
html[data-flow-skin="on"] [data-trajectory-scroll] [class*="_contentColumn"],
html[data-flow-skin="on"] [data-trajectory-scroll] [class*="_eventColumn"] {
	background-color: transparent !important;
	background-image: none !important;
	-webkit-backdrop-filter: none !important;
	backdrop-filter: none !important;
	box-shadow: none !important;
}

/* 顶部汇总区内部的工具条、时间轴等子块，背景一并抹平，只留外层那一层深底。 */
html[data-flow-skin="on"] [data-trajectory-scroll] [data-summary-scroll-region] > * {
	background-color: transparent !important;
	background-image: none !important;
	box-shadow: none !important;
}

/* 文件 diff 预览卡（deliverables 里「已编辑 xxx」点开的那张）。
   原生 5.5% 白底、零模糊，背后的对话正文直接压在代码行上。
   用 [data-review-view] 定位它的外层卡片，不依赖 CSS 模块哈希。 */
html[data-flow-skin="on"] div:has(> div > [data-review-view]) {
	background-color: rgba(18, 26, 42, 0.72) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(20px) saturate(130%);
	backdrop-filter: blur(20px) saturate(130%);
	box-shadow:
		0 24px 60px rgba(2, 6, 12, 0.34),
		inset 0 0 0 1px rgba(255, 255, 255, 0.08) !important;
}
/* 对话历史预览卡（右侧轨道上悬停会话点时弹出的那一块）。
   原生只有 5.5% 白底、完全没有模糊，背后的正文直接透上来压在标题上。
   用 :has 找它的父级，避免写死 CSS 模块的哈希前缀。 */
html[data-flow-skin="on"] div:has(> div[class*="previewPrompt"]) {
	background-color: rgba(255, 255, 255, 0.08) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(8px);
	backdrop-filter: blur(8px);
	border-radius: 20px !important;
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.07) !important;
}
/* 模态弹窗（添加插件、设置、确认框这些都走宿主同一个 Dialog 组件：
   role="dialog" aria-modal="true"）。它的底色是 --dsw-alias-bg-layer-2，
   皮肤把这个变量压到 94% 之后本来够实，但运行时的玻璃扫描又把这类
   "半透明深底的大面板"统一刷成 72%，于是弹窗下面的列表文字整片透上来。
   模态弹窗按定义就不能让背后的内容可读，这里定死一档接近实心的深色。 */
html[data-flow-skin="on"] [role="dialog"][aria-modal="true"] {
	background-color: rgba(11, 17, 28, 0.96) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(30px);
	backdrop-filter: blur(30px);
}

/* 对话里「已编辑 xxx」那张卡，鼠标停 500ms 弹出的代码预览
   （dsh-client-ui-deliverables 的 ChangedFilePreview，外套 HoverCard 的 preview 变体）。
   那张卡自己的底色吃 --dsw-alias-bg-layer-1，皮肤把这个变量压到白 5.5%，
   于是整张浮在正文上的卡是全透明的，下面的对话正文整片透上来压在代码行上。
   卡里带 data-changes-hover-preview 这个稳定标记（源码里写死的），按它定位；
   外层那张带圆角和阴影的壳也一起补，否则四角还会露出一圈透光的边。 */
html[data-flow-skin="on"] [data-changes-hover-preview],
html[data-flow-skin="on"] div:has(> [data-changes-hover-preview]) {
	background-color: rgba(13, 20, 32, 0.97) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(24px);
	backdrop-filter: blur(24px);
}

/* 右侧栏点「全屏」之后那一层。它铺满整个窗口、盖住对话，
   但自己的底色没有：里面的面板吃 --dsw-alias-bg-base，而皮肤把这个变量设成了全透明
   （平时贴在流光上用不到底色，全屏盖在正文上就露馅了），于是对话文字整片透上来叠字。
   底要铺在「面板」上，不是铺在外层容器上：
   外层容器一直占满窗口（收起时靠把面板滑出屏幕来隐藏），给它铺色会盖住对话；
   而面板本身只在有内容时才存在，铺在它身上正好"有内容才挡、没内容不挡"。
   面板宿主自己的底色吃 --dsw-alias-bg-base，皮肤把这个变量设成了全透明。 */
html[data-flow-skin="on"] [data-sidebar-right-panel="fullscreen"] [class*="_tabHost"] {
	background-color: rgba(12, 18, 30, 0.94) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(24px);
	backdrop-filter: blur(24px);
}

/* 右侧栏全屏时，顶部那条窗口拖动区被面板吃掉了。
   面板（dockkit 的 pane / 它的标签条）在 macOS 上被声明为「不参与窗口拖动」
   （._pane 与 ._stripChrome 都是 -webkit-app-region: no-drag），而全屏时它铺满窗口、
   连顶部那条 28px 的拖动带一起盖住。Electron 的拖动区是几何相减，被 no-drag 盖住就拖不动了。
   这里只把「不参与拖动」这个声明撤掉，让下面的拖动带重新露出来：
   面板本身不声明 drag，所以不会误拖，里面的按钮另有自己的 no-drag。 */
html[data-flow-skin="on"] [data-sidebar-right-panel="fullscreen"] [data-dockkit-pane],
html[data-flow-skin="on"] [data-sidebar-right-panel="fullscreen"] [class*="_stripChrome"] {
	-webkit-app-region: initial !important;
}

/* 插件市场的「任务」面板（dshmarket 的 .opPanel，浮在页面右上角）。
   它的底色吃 --dsw-alias-bg-layer-1，皮肤把这个变量压到白 5.5% 之后，
   整个面板就只剩一层几乎透明的雾，后面的插件卡片、分类标签整片透上来，
   和任务行叠在一起看着像字压字。浮在内容上的面板必须压得住底下的东西，
   所以单独给一档更实的深玻璃（和 diff 预览卡同一档）。 */
html[data-flow-skin="on"] [class*="_opPanel"] {
	background-color: rgba(18, 26, 42, 0.88) !important;
	background-image: none !important;
	-webkit-backdrop-filter: blur(24px) saturate(130%);
	backdrop-filter: blur(24px) saturate(130%);
	box-shadow:
		0 24px 60px rgba(2, 6, 12, 0.40),
		inset 0 0 0 1px rgba(255, 255, 255, 0.09) !important;
}
/* 底部座位遮罩：官方 .composerSeat 本来就有 linear-gradient(透明 → --dsw-alias-bg-base 36px)，
   皮肤把 bg-base 设成全透明后它等于没颜色，正文就会透到输入框底下。
   这里在 active 阶段（有聊天记录时）把座位这一层的渐变换成固定色，写法跟官方一样，只是给个具体值。
   只在 active 阶段铺，空白页座位居中时不铺，避免横出一条带子。 */
/* 左栏的滚动区（会话列表那一片）底部做渐隐：内容滚到底时慢慢消失，
   不会露半行字压在下面的用量面板上。用 mask 而不是盖一层底色，
   因为底色要猜背景色，mask 不挑背景。 */
html[data-flow-skin="on"] [class*="sidebarCol"] [class*="scrollArea"] {
	-webkit-mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 44px), transparent 100%) !important;
	mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 44px), transparent 100%) !important;
}
html[data-flow-skin="on"] [data-phase="active"] [class*="composerSeat"] {
	background: none !important;
}
/* 侧栏顶部的鲸鱼标和 deepseek 字标。FishLogo 画的是 currentColor，
   宿主给的是二级文字色，压在深玻璃上偏灰；皮肤里统一提到接近白，
   和右边的窗口按钮保持同一亮度。 */
/* 轨迹页顶部那一条（时间轴缩略条）。原生底色是 bg-layer-2，接近黑，
   压在流光上是横着一条暗带。换成和行同一档的白玻璃。 */
html[data-flow-skin="on"] [class*="_plot"] {
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.01), rgba(255, 255, 255, 0)) !important;
	-webkit-backdrop-filter: blur(40px);
	backdrop-filter: blur(40px);
}
/* 缩略条左侧那 28px 的「更早历史」按钮，原生是从 bg-layer-2 渐隐到透明，
   底色一改它就露出一条黑边。跟着换成同一档白玻璃。 */
html[data-flow-skin="on"] [class*="earlierHistory"] {
	background: linear-gradient(to right, rgba(255, 255, 255, 0.01) 0px, rgba(255, 255, 255, 0.01) 38%, transparent 100%) !important;
}
/* 代码块。对话里的围栏代码是 shiki 渲染的，颜色写在内联 style 上，
   改 token 管不到它，只能直接压 pre。轨迹页的源码面板自己声明了
   background: var(--dsw-alias-bg-layer-1) !important，也要单独压一次。 */
html[data-flow-skin="on"] pre,
html[data-flow-skin="on"] pre > code {
	background-color: rgba(19, 33, 58, 0.86) !important;
}
html[data-flow-skin="on"] [class*="programSource"],
html[data-flow-skin="on"] [class*="programSource"] pre {
	background-color: rgba(19, 33, 58, 0.86) !important;
}
html[data-flow-skin="on"] [class*="brandIdentity"] {
	color: rgba(255, 255, 255, 0.92) !important;
}
/* 费用计量在标题栏里那个「费用明细」胶囊。它是插件自己画的实色小方块，
   颜色偏暖黑，压在流光上像一个缺口。列进已知例外，统一成浅玻璃。 */
html[data-flow-skin="on"] .cm-stat-entry,
html[data-flow-skin="on"] [class*="cm-stat-entry"] {
	background-color: rgba(255, 255, 255, 0.10) !important;
	background-image: none !important;
	color: rgba(255, 255, 255, 0.92) !important;
	border: 0.5px solid rgba(255, 255, 255, 0.16) !important;
	border-radius: 8px !important;
	box-shadow: none !important;
}
html[data-flow-skin="on"] .cm-stat-entry:hover,
html[data-flow-skin="on"] [class*="cm-stat-entry"]:hover {
	background-color: rgba(255, 255, 255, 0.16) !important;
}
/* 座位这层不用填色，改成磨砂：伪元素承担 backdrop-filter，顶部 40px 用 mask 渐入，
   背后的正文被糊成一层雾，不会像填色那样横出一条黑板。
   z-index:-1 能留在座位内部，因为座位自己有 z-index:9 + sticky，本身就是一个层叠上下文。 */
html[data-flow-skin="on"] [data-phase="active"] [class*="composerSeat"]::before {
	content: '';
	position: absolute;
	inset: 0;
	z-index: -1;
	pointer-events: none;
	background: linear-gradient(180deg, rgba(9, 15, 26, 0) 0px, rgba(9, 15, 26, 0.12) 64px);
	-webkit-backdrop-filter: blur(7px) saturate(115%);
	backdrop-filter: blur(7px) saturate(115%);
	-webkit-mask-image: linear-gradient(180deg, transparent 0px, #000 64px);
	mask-image: linear-gradient(180deg, transparent 0px, #000 64px);
}
/* 用户消息气泡。DSH 给它挂了 data-message-bubble（源码 UserContent.tsx 里写死的），
   原生底色是 --dsw-specific-bubble 的实色深灰，压在流光上就是一块黑板。
   这里改成和输入框一模一样的一套值：纯白玻璃 8% + 12px 模糊 + 内描边，不投外阴影。 */
html[data-flow-skin="on"] [data-message-bubble] {
	background-color: rgba(255, 255, 255, 0.08) !important;
	background-image: none !important;
	-webkit-backdrop-filter: none !important;
	backdrop-filter: none !important;
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.07) !important;
}
/* 提问回显面板（AskUserQuestion 的问答记录）。它外层的气泡不带 data-message-bubble
   （QuestionReplyView.tsx 只传了 className），所以上面那条规则够不到它。
   唯一稳定的抓手是外层 div 的 data-question-reply，结构是
   [data-question-reply] > .bubbleWidth > UserMessageBubble。 */
html[data-flow-skin="on"] [data-question-reply] > div:first-child > :first-child {
	background-color: rgba(255, 255, 255, 0.08) !important;
	background-image: none !important;
	-webkit-backdrop-filter: none !important;
	backdrop-filter: none !important;
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.07) !important;
}
/* 气泡里那层 markdown 容器可能还带自己的实色底（不同版本包法不一样），
   一层层叠上去会把玻璃又盖回深灰。这里只清直接子层，代码块/表格这些深层保留原样。 */
html[data-flow-skin="on"] [data-message-bubble] > div,
html[data-flow-skin="on"] [data-message-bubble] > div > div:first-child {
	background-color: transparent !important;
	background-image: none !important;
}
/* 问答记录里的 <dl>（AskQuestionCard 的内容容器）：它只是内部排版容器，形状是方的。
   外层圆角气泡已经负责玻璃了，这里要是再给背景和描边，就会在圆角气泡里套出一个尖角方框。
   所以这里一律清成透明的。 */
html[data-flow-skin="on"] dl[class*="card"],
html[data-flow-skin="on"] dl {
	background-color: transparent !important;
	background-image: none !important;
	-webkit-backdrop-filter: none !important;
	backdrop-filter: none !important;
	box-shadow: none !important;
}
/* 卡片内部保持透明：只让最外层这一张玻璃负责颜色和模糊，层层叠加会把流光洗成死灰。 */
html[data-flow-skin="on"] [data-composer-card] [data-input-scroll],
html[data-flow-skin="on"] [data-composer-card] [class*="scroll"] {
	background-color: transparent !important;
	background-image: none !important;
}

/* 行内代码/高亮块：应用给的是实色深灰，这里统一压成薄玻璃 */
html[data-flow-skin="on"] code,
html[data-flow-skin="on"] kbd,
html[data-flow-skin="on"] samp {
	background-color: rgba(255, 255, 255, 0.10) !important;
	background-image: none !important;
	border-radius: 5px;
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}
html[data-flow-skin="on"] #dsh-flow-canvas { display: block !important; }
html[data-flow-skin="on"] #dsh-flow-fallback { display: block !important; }
#dsh-flow-canvas {
	position: fixed; inset: 0; z-index: 0; pointer-events: none;
	width: 100%; height: 100%; border: 0; margin: 0; padding: 0;
	background: transparent;
	/* 压暗一点：着色器本身是参考页原值，但那套值是给深色页面调的，
	   白字压在上面读着费劲。这里不碰着色器常量，只在合成后统一压亮度。 */
	filter: brightness(0.90);
}
html:not([data-flow-skin="on"]) #dsh-flow-fallback,
html:not([data-flow-skin="on"]) #dsh-flow-canvas,
html:not([data-flow-skin="on"]) #dsh-flow-fallback,
html:not([data-flow-skin="on"]) #dsh-flow-grain {
	opacity: 0 !important;
	pointer-events: none !important;
}
#dsh-flow-canvas, #dsh-flow-fallback { transition: opacity 160ms ease; }
/* ------------------------------------------------- 设置 → 通用 里的皮肤选项
   和「外观」那三张卡同一族：同样的尺寸、同样的选中态、同样的分隔线，
   只是这一组只有两张卡（关 / 流光）。全部走宿主槽位渲染，不碰别人的行。 */
.flow-skin-group {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 16px 0;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}
.flow-skin-title {
	font-size: 14px;
	font-weight: 400;
	line-height: 22px;
	color: var(--dsw-alias-label-primary);
}
/* 这一组就是"外观"本身：四张卡（浅色/深色/跟随系统/流光）。
   宿主那一行写死三项、没有加卡入口，所以整组由插件重画；原生那行由脚本藏掉
   （见 hideNativeRow：只藏"有 aria-pressed 按钮、但没有我们卡片"的那一格）。 */
.flow-skin-row { display: flex; align-items: stretch; gap: 8px; flex-wrap: wrap; }
.flow-skin-cube {
	box-sizing: border-box;
	flex: 1 1 132px;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 4px;
	padding: 20px 10px;
	border: 0.5px solid var(--dsw-alias-border-l4);
	border-radius: var(--dsw-radius-xl);
	background: transparent;
	font: inherit;
	font-size: 14px;
	line-height: 22px;
	color: var(--dsw-alias-label-primary);
	cursor: pointer;
}
@media (hover: hover) {
	.flow-skin-cube:hover:not(.flow-skin-cube-on) { background: var(--dsw-alias-interactive-bg-hover); }
}
.flow-skin-cube-on {
	background: var(--dsw-alias-bg-module-platform);
	border-color: var(--dsw-alias-border-selected);
}
.flow-skin-cube:focus-visible { outline: 2px solid var(--dsw-alias-border-selected, #7DA2F0); outline-offset: 2px; }
@media (max-width: 767px) {
	.flow-skin-cube { flex: 1 1 0; padding: 12px 2px; font-size: 13px; }
}
`;

		// --------------------------------------------------------------- shaders
		// 与参考页一字不差的 ES 3.0 原文。
		const VERT_300 = `#version 300 es
in vec4 a_pos;
void main(){ gl_Position = a_pos; }
`;

		const FRAG_300 = `#version 300 es
precision mediump float;

uniform vec2 u_res;
uniform vec2 u_loop1, u_loop2, u_loop3, u_loop4;
uniform vec2 u_light;
uniform float u_core, u_halo;
out vec4 outColor;

const vec3 C1 = vec3(0.0);
const vec3 C2 = vec3(0.0);
const vec3 C3 = vec3(32.0, 74.0, 126.0) / 255.0;   /* 主蓝 */
const vec3 C4 = vec3(206.0, 200.0, 187.0) / 255.0; /* 暖白 */
const vec3 C5 = vec3(0.0);

const float SCALE  = 1.19;
const vec2  OFFSET = vec2(-1.24, -0.48);
const float GRAIN  = 0.005;
const float VIG    = 0.38;
const float BLOOM_T = 0.61, BLOOM_R = 0.18, BLOOM_S = 0.40;

vec3 mod289(vec3 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x){ return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v){
	const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
	const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
	vec3 i  = floor(v + dot(v, C.yyy));
	vec3 x0 = v - i + dot(i, C.xxx);
	vec3 g = step(x0.yzx, x0.xyz);
	vec3 l = 1.0 - g;
	vec3 i1 = min(g.xyz, l.zxy);
	vec3 i2 = max(g.xyz, l.zxy);
	vec3 x1 = x0 - i1 + C.xxx;
	vec3 x2 = x0 - i2 + C.yyy;
	vec3 x3 = x0 - D.yyy;
	i = mod289(i);
	vec4 p = permute(permute(permute(
			 i.z + vec4(0.0, i1.z, i2.z, 1.0))
		   + i.y + vec4(0.0, i1.y, i2.y, 1.0))
		   + i.x + vec4(0.0, i1.x, i2.x, 1.0));
	float n_ = 0.142857142857;
	vec3 ns = n_ * D.wyz - D.xzx;
	vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
	vec4 x_ = floor(j * ns.z);
	vec4 y_ = floor(j - 7.0 * x_);
	vec4 x = x_ * ns.x + ns.yyyy;
	vec4 y = y_ * ns.x + ns.yyyy;
	vec4 h = 1.0 - abs(x) - abs(y);
	vec4 b0 = vec4(x.xy, y.xy);
	vec4 b1 = vec4(x.zw, y.zw);
	vec4 s0 = floor(b0) * 2.0 + 1.0;
	vec4 s1 = floor(b1) * 2.0 + 1.0;
	vec4 sh = -step(h, vec4(0.0));
	vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
	vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
	vec3 p0 = vec3(a0.xy, h.x);
	vec3 p1 = vec3(a0.zw, h.y);
	vec3 p2 = vec3(a1.xy, h.z);
	vec3 p3 = vec3(a1.zw, h.w);
	vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
	p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
	vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
	m = m * m;
	return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}

float hash(vec2 p){
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float fbm(vec3 p){
	return 0.6 * snoise(p);
}

/* 两层扭曲的流体噪声：光在里面慢慢翻 */
float fluid(vec2 uv){
	float n1 = fbm(vec3(uv * 0.6, 0.0) + vec3(u_loop1.y, 0.0, u_loop1.x));
	float n2 = fbm(vec3(uv * 0.6 + 5.2, 1.3) + vec3(0.0, u_loop1.y, u_loop1.x));
	vec2 w1 = vec2(n1, n2) * 0.6;
	float n3 = fbm(vec3((uv + w1) * 0.7 + 1.7, 3.1) + vec3(u_loop2.y, 0.0, u_loop2.x));
	float n4 = fbm(vec3((uv + w1) * 0.7 + 9.2, 5.7) + vec3(0.0, u_loop2.y, u_loop2.x));
	vec2 w2 = vec2(n3, n4) * 0.5;
	return fbm(vec3((uv + w1 + w2) * 0.5, 0.0) + vec3(u_loop3.y, 0.0, u_loop3.x));
}

vec2 curl(vec2 uv){
	float eps = 0.02;
	vec3 o = vec3(0.0, u_loop3.y, u_loop3.x);
	float n  = snoise(vec3(uv * 0.8, 0.0) + o);
	float nx = snoise(vec3((uv + vec2(eps, 0.0)) * 0.8, 0.0) + o);
	float ny = snoise(vec3((uv + vec2(0.0, eps)) * 0.8, 0.0) + o);
	return vec2(-(ny - n) / eps, (nx - n) / eps) * 0.003;
}

void main(){
	float aspect = u_res.x / u_res.y;
	vec2 uv = gl_FragCoord.xy / u_res;
	vec2 suv = vec2(uv.x * aspect, uv.y) * SCALE + OFFSET;

	vec2 c = curl(suv);
	vec2 uvd = suv + c * 12.0;

	float f = fluid(uvd);
	float swirl = snoise(vec3(uvd * 0.8 + f * 1.5, 0.0) + vec3(u_loop4.y, 0.0, u_loop4.x)) * 0.5 + 0.5;
	float n = f * 0.5 + 0.5;

	vec3 col = mix(C1, C2, smoothstep(0.2, 0.5, n));
	col = mix(col, C3, smoothstep(0.35, 0.65, n + swirl * 0.25));
	col = mix(col, C4, smoothstep(0.6, 0.85, swirl) * 0.55);
	col = mix(col, C5, smoothstep(0.5, 0.8, n * swirl) * 0.35);

	/* 颗粒：跟着流体走，不是贴一张噪点 */
	vec2 flowOffset = (uvd - suv) * u_res.y;
	vec2 gp = floor((uv * u_res + flowOffset) / 5.0);
	col += (hash(gp) * 2.0 - 1.0) * GRAIN;

	/* 自发光：亮的地方自己变成光源 */
	float luma = dot(col, vec3(0.299, 0.587, 0.114));
	float bloom = smoothstep(BLOOM_T - BLOOM_R, BLOOM_T + BLOOM_R, luma);
	col += (col * 0.85 + vec3(0.15, 0.145, 0.13)) * bloom * BLOOM_S;

	/* 虚拟光点（暖光） */
	/* 宽屏上按原公式 *aspect 会把光点压成一条竖线，这里只保留三分之一补偿 */
	vec2 lscale = vec2(mix(1.0, aspect, 0.35), 1.0);
	float ld = length((uv - u_light) * lscale);
	float core = exp(-ld * ld * 4.5);
	float halo = exp(-ld * 1.8);
	col += vec3(1.0, 0.97, 0.9) * core * u_core + vec3(0.72, 0.8, 1.0) * halo * u_halo;

	float vig = 1.0 - smoothstep(0.35, 0.75, length(uv - 0.5));
	col = mix(col * (1.0 - VIG), col, vig);

	outColor = vec4(col, 1.0);
}
`;

		// 参考页的降级规则：去掉 #version 行、in → attribute、out → gl_FragColor。
		const toES1 = (src) =>
			src
				.replace('#version 300 es\n', '')
				.replace('in vec4 a_pos', 'attribute vec4 a_pos')
				.replace('out vec4 outColor', '')
				.replace(/outColor/g, 'gl_FragColor');

		// 参考页的四组噪声循环：周期 3.0–4.2 秒，15 倍速。
		const PERIODS = [3000, 3300, 3900, 4200];
		const SPEEDS = [0.0102, 0.0085, 0.0068, 0.00595];
		const TAU = Math.PI * 2;
		const TIME_SCALE = 3.75;  /* 参考页 15 → 先减半到 7.5，再按用户要求减半 */

		// ------------------------------------------------------------- renderer
		function createRenderer(canvas) {
			const st = {
				gl: null,
				mode: null,
				prog: null,
				uni: null,
				raf: 0,
				running: false,
				acc: 0,
				bootAt: 0,
				lastAt: 0,
				quality: 0.72,
				samples: [],
				w: 0,
				h: 0,
				lost: false,
				light: [0.76, 0.26],
				ticks: 0,
			};

			const loops = PERIODS.map((period, i) => ({
				period: period,
				radius: (SPEEDS[i] * period) / TAU,
			}));

			const stillMode = () =>
				!!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

			function compile(gl, type, src) {
				const sh = gl.createShader(type);
				gl.shaderSource(sh, src);
				gl.compileShader(sh);
				if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
					const log = gl.getShaderInfoLog(sh);
					gl.deleteShader(sh);
					throw new Error(log || 'shader compile failed');
				}
				return sh;
			}

			function boot() {
				const attrs = {
					alpha: false,
					antialias: false,
					depth: false,
					stencil: false,
					premultipliedAlpha: false,
					preserveDrawingBuffer: false,
					powerPreference: 'low-power',
				};
				let gl = canvas.getContext('webgl2', attrs);
				let mode = 'webgl2';
				if (!gl) {
					gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
					mode = 'webgl1';
				}
				if (!gl) throw new Error('WebGL unavailable');
				st.gl = gl;
				st.mode = mode;

				const es3 = mode === 'webgl2';
				const vsSrc = es3 ? VERT_300 : toES1(VERT_300);
				const fsSrc = es3 ? FRAG_300 : toES1(FRAG_300);

				const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
				const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
				const prog = gl.createProgram();
				gl.attachShader(prog, vs);
				gl.attachShader(prog, fs);
				gl.linkProgram(prog);
				gl.deleteShader(vs);
				gl.deleteShader(fs);
				if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
					throw new Error(gl.getProgramInfoLog(prog) || 'program link failed');
				}
				gl.useProgram(prog);
				st.prog = prog;

				const buf = gl.createBuffer();
				gl.bindBuffer(gl.ARRAY_BUFFER, buf);
				// 和参考页一样的两个三角（TRIANGLE_STRIP）。
				gl.bufferData(
					gl.ARRAY_BUFFER,
					new Float32Array([-1, -1, 0, 1, 1, -1, 0, 1, -1, 1, 0, 1, 1, 1, 0, 1]),
					gl.STATIC_DRAW,
				);
				const loc = gl.getAttribLocation(prog, 'a_pos');
				gl.enableVertexAttribArray(loc);
				gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0);

				st.uni = {
					res: gl.getUniformLocation(prog, 'u_res'),
					light: gl.getUniformLocation(prog, 'u_light'),
					core: gl.getUniformLocation(prog, 'u_core'),
					halo: gl.getUniformLocation(prog, 'u_halo'),
					loops: [1, 2, 3, 4].map((i) => gl.getUniformLocation(prog, 'u_loop' + i)),
				};
				st.lost = false;
				st.w = 0;
				st.h = 0;
				st.acc = 0;
				resize();
			}

			function resize() {
				const gl = st.gl;
				if (!gl) return false;
				// 画布是 fixed inset:0，直接用视口尺寸：插件在启动早期挂载时
				// 元素的 offsetWidth 还可能是 0，那样会把画布缩成 2×2。
				const cw = Math.max(1, window.innerWidth || 1);
				const ch = Math.max(1, window.innerHeight || 1);
				// 和参考页一致：宽 ≤1400、总像素 ≤100 万，剩下的交给 CSS 拉伸。
				const k = Math.min(1, 1400 / cw, Math.sqrt(1e6 / (cw * ch)));
				const w = Math.max(2, Math.floor(cw * k));
				const h = Math.max(2, Math.floor(ch * k));
				if (w === st.w && h === st.h) return false;
				st.w = w;
				st.h = h;
				canvas.width = w;
				canvas.height = h;
				gl.viewport(0, 0, w, h);
				return true;
			}

			function setLoops(advance) {
				const gl = st.gl;
				if (!gl || !st.uni) return;
				st.acc += advance;
				for (let i = 0; i < loops.length; i++) {
					const L = loops[i];
					const e = ((st.acc % L.period) + L.period) % L.period;
					const ang = (e / L.period) * TAU;
					gl.uniform2f(st.uni.loops[i], L.radius * Math.sin(ang), L.radius * (1 - Math.cos(ang)));
				}
			}

			function draw(seconds) {
				const gl = st.gl;
				if (!gl || st.lost || !st.uni) return;
				// 暖光自己也在极慢地漂，几十秒一个来回。
				// 参考页把光点放在 uv(0.76,0.26)，那是它自己的版式；
				// 我们这里同一位置被右侧栏盖住，挪到对话区上方才看得见。
				st.light[0] = 0.45 + 0.045 * Math.sin(seconds * 0.021 + 0.4);
				st.light[1] = 0.58 + 0.035 * Math.sin(seconds * 0.017 + 1.9);
				gl.uniform2f(st.uni.res, st.w, st.h);
				gl.uniform2f(st.uni.light, st.light[0], st.light[1]);
				gl.uniform1f(st.uni.core, 0.14);
				gl.uniform1f(st.uni.halo, 0.20);
				gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
				st.ticks += 1;
				if (st.ticks % 30 === 1) {
					try {
						const px = new Uint8Array(4);
						gl.readPixels(Math.floor(st.w / 2), Math.floor(st.h / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
						st.pixel = [px[0], px[1], px[2], px[3]];
					} catch (err) { st.pixel = 'err'; }
				}
			}

			function tick(now) {
				st.raf = 0;
				if (!st.running) return;
				st.raf = window.requestAnimationFrame(tick);
				const dt = st.lastAt ? Math.min((now - st.lastAt) / 1000, 0.1) : 0.016;
				st.lastAt = now;
				if (document.hidden) return;
				if (st.slow && st.lastAt2 && now - st.lastAt2 < 50) return;
				if (st.slow) st.lastAt2 = now;
				st.frames = (st.frames || 0) + 1;
				try {
					setLoops(dt * TIME_SCALE * (st.slow ? 0.35 : 1));
					draw((now - st.bootAt) / 1000);
					st.errs = 0;
				} catch (err) {
					// 逐帧抛错时循环还在转（帧数照涨），但画面不动——看门狗会被骗过。
					// 这里直接把自己标记成坏掉，交给上层重挂。
					st.errs = (st.errs || 0) + 1;
					if (st.errs > 3) {
						st.running = false;
						if (st.raf) { window.cancelAnimationFrame(st.raf); st.raf = 0; }
						st.gl = null;
					}
				}
			}

			function start() {
				if (!st.gl || st.lost) {
					// 上下文丢了不能静默放弃：重建一次，重建失败才算真坏。
					if (!boot()) return;
					st.lost = false;
				}
				canvas.style.display = 'block';
				// 以前这里遇到 prefers-reduced-motion 就"只画一帧然后停"，
				// 结果是画面冻在一帧上、看门狗每轮重挂又画出同一帧——用户看到的就是"卡死"。
				// 现在改成"降速慢放"：仍然循环，只是速度降到 0.35、帧率压到 20。
				st.slow = stillMode();
				// 以 raf 句柄为唯一判据：running 只是派生量，两者分开存必然漂移。
				st.running = true;
				if (!st.bootAt) st.bootAt = performance.now();
				st.lastAt = 0;
				if (!st.raf) st.raf = window.requestAnimationFrame(tick);
			}

			function stop() {
				st.running = false;
				if (st.raf) {
					window.cancelAnimationFrame(st.raf);
					st.raf = 0;
				}
			}

			return {
				state: st,
				boot,
				resize,
				start,
				stop,
				redraw() {
					if (!st.gl || st.lost) return;
					const grew = resize();
					if (grew) setLoops(0.001);
					draw(st.running ? (performance.now() - st.bootAt) / 1000 : 12);
				},
			};
		}

		// ----------------------------------------------------------------- layer
		function mountFlowLayer() {
			const disposers = [];

			const fallback = document.createElement('div');
			fallback.id = 'dsh-flow-fallback';
			fallback.setAttribute('aria-hidden', 'true');
			fallback.style.background = FALLBACK_BG;

			const canvas = document.createElement('canvas');
			canvas.id = 'dsh-flow-canvas';
			canvas.setAttribute('aria-hidden', 'true');
			canvas.style.display = 'block';   /* 上一代失败时会把画布 display:none，这里显式复位 */

			// 挂进应用的根布局里（而不是 body 末尾）：这样它天然排在内容下面，
			// 又不会被应用自己的不透明底衬盖住。
			// 热更新可能留下上一代的层，先清干净再挂，避免两份画布抢同一个位置。
			document.querySelectorAll('#dsh-flow-fallback, #dsh-flow-canvas, #dsh-flow-diag').forEach((el) => el.remove());

			// 只能挂在 #root 里面，绝不能挂到 body：
			// 应用有一条 html[data-platform=darwin] body>:not(#root){-webkit-app-region:no-drag}，
			// 任何铺满窗口的 body 直接子节点都会把 macOS 的窗口拖动区整块吃掉（表现为窗口拖不动）。
			// 优先挂进 #root 里应用那层 div 的最前面；它还没渲染出来时先挂 #root，
			// 等应用那层出现再挪进去。被 React 摘掉也会自动重挂。
			function attachHost() {
				const appLayer = document.querySelector('#root > div');
				if (appLayer) {
					if (canvas.parentElement !== appLayer) {
						appLayer.insertBefore(fallback, appLayer.firstChild);
						appLayer.insertBefore(canvas, fallback.nextSibling);
					}
				} else if (!canvas.isConnected) {
					const root = document.getElementById('root');
					if (root) {
						root.appendChild(fallback);
						root.appendChild(canvas);
					}
				}
			}
			attachHost();
			const attachObserver = new MutationObserver(() => { attachHost(); });
			const rootEl = document.getElementById('root');
			if (rootEl) attachObserver.observe(rootEl, { childList: true, subtree: true });


			disposers.push(() => {
				try { attachObserver.disconnect(); } catch (err) { /* 忽略 */ }
				fallback.remove();
				canvas.remove();
				const sh = document.getElementById('dsh-flow-root');
				if (sh && sh.childElementCount === 0) sh.remove();   // 清掉上一版留下的壳
			});

			const renderer = createRenderer(canvas);
			let broken = false;

			const onLost = (event) => {
				event.preventDefault(); // 保住上下文，等它自己回来
				renderer.state.lost = true;
				renderer.stop();
			};
			const onRestored = () => {
				try {
					renderer.boot();
					renderer.start();
					document.body.dataset.flowState = renderer.state.mode || '';
				} catch (err) {
					fail(err);
				}
			};
			canvas.addEventListener('webglcontextlost', onLost, false);
			canvas.addEventListener('webglcontextrestored', onRestored, false);
			disposers.push(() => {
				canvas.removeEventListener('webglcontextlost', onLost, false);
				canvas.removeEventListener('webglcontextrestored', onRestored, false);
			});

			function fail(err) {
				// 画不出来时至少让兜底渐变顶上，用户看到的是"背景在"，而不是一块纯色。
				try {
					const fb = document.getElementById('dsh-flow-fallback');
					if (fb) fb.style.display = 'block';
				} catch (e) { /* 忽略 */ }
				window.__flowErr = String((err && err.message) || err).slice(0, 90);
				if (broken) return;
				broken = true;
				// WebGL 起不来就退回静态渐变：还是同一片蓝色流光，只是不动。
				renderer.stop();
				canvas.style.display = 'none';
				document.body.dataset.flowState = 'fallback';
				if (window.console && window.console.warn) {
					window.console.warn('[flow-skin] WebGL unavailable, using static gradient:', err && err.message);
				}
			}

			try {
				renderer.boot();
				renderer.start();
				document.body.dataset.flowState = renderer.state.mode || '';
			} catch (err) {
				fail(err);
			}



			// 尺寸变化去抖，避免拖动窗口时反复重建画布
			let resizeTimer = 0;
			const onResize = () => {
				if (resizeTimer) window.clearTimeout(resizeTimer);
				resizeTimer = window.setTimeout(() => {
					resizeTimer = 0;
					renderer.redraw();
				}, 120);
			};
			window.addEventListener('resize', onResize, false);
			let observer = null;
			if (typeof window.ResizeObserver === 'function') {
				observer = new window.ResizeObserver(onResize);
				observer.observe(document.documentElement);
			}
			disposers.push(() => {
				window.removeEventListener('resize', onResize, false);
				if (resizeTimer) window.clearTimeout(resizeTimer);
				if (observer) observer.disconnect();
			});

			// 页面不可见就停，回来再续 —— 后台不该继续跑 GPU
			const onVisibility = () => {
				if (document.hidden) renderer.stop();
				else if (!broken) {
					renderer.start();
					renderer.redraw();
				}
			};
			document.addEventListener('visibilitychange', onVisibility, false);
			disposers.push(() => document.removeEventListener('visibilitychange', onVisibility, false));

			// 可见性只由状态机（html[data-flow-skin]）一处决定，这里不再监听深色属性——
			// 那条通路会在切换中途把渲染停一帧，肉眼看就是闪。

			return {
				get host() { return canvas.parentElement; },
				start() {
					if (broken) return;
					try {
						renderer.start();
						renderer.redraw();
					} catch (err) {
						/* 起不来就交给 fallback 渐变 */
					}
				},
				stop() {
					renderer.stop();
				},
				running() {
					return !!(renderer.state && renderer.state.running);
				},
				frames() {
					return (renderer.state && renderer.state.frames) || 0;
				},
				pixel() {
					return (renderer.state && renderer.state.pixel) || null;
				},
				ok() {
					// 循环在转、上下文还在、没有连续抛错
					return !!(renderer.state && renderer.state.gl && renderer.state.running && !(renderer.state.errs > 3));
				},
				dispose() {
					renderer.stop();
					// 关键：把 WebGL 上下文显式丢掉。不丢的话每重建一次就多占一个上下文，
					// 浏览器有上限（通常 8~16 个），切几次之后新画布拿不到上下文 → 画不出来，
					// 屏幕上就只剩底色（纯色、没有渐变）。
					try {
						const gl = renderer.state && renderer.state.gl;
						if (gl && gl.getExtension) {
							const lose = gl.getExtension('WEBGL_lose_context');
							if (lose) lose.loseContext();
						}
					} catch (err) { /* 忽略 */ }
					for (let i = disposers.length - 1; i >= 0; i--) {
						try {
							disposers[i]();
						} catch (err) {
							/* 清理失败不该挡住下一次清理 */
						}
					}
				},
			};
		}


		// ------------------------------------------------------- 开关偏好
		// 只记在本机浏览器存储里（页面 origin 是 dsh-app://app，跨端口、跨重启都不变）。
		// 不往 Host 写文件、不发请求：开关是纯前端的偏好，没有需要和 Host 同步的状态。
		// 构建标记：排查时一眼看出页面里跑的是哪一版（不做功能，只做识别）。
		try { window.__DSH_FLOW_SKIN_BUILD__ = '2.4.32'; } catch (err) { /* 忽略 */ }

		const PREF_KEY = 'dsh_flow_pref';

		function readLocal() {
			try {
				const v = window.localStorage.getItem(PREF_KEY);
				if (v === 'on') return true;
				if (v === 'off') return false;
				// 1.x 存的是 flow / native，迁移过来。
				if (v === 'flow') return true;
				if (v === 'native') return false;
			} catch (err) { /* 存储不可用时当没记录 */ }
			return null;
		}

		// true / false；没有记录返回 null，由调用方决定默认值。
		function readPref() {
			return readLocal();
		}

		function writePref(on) {
			try {
				window.localStorage.setItem(PREF_KEY, on ? 'on' : 'off');
			} catch (err) { /* 存储不可用就只在本次会话里生效 */ }
		}

		// ----------------------------------------------------------------- glass
		// 应用自带的深色面板（气泡、抽屉、第三方插件面板）用的是不透明实色，
		// 铺在流光上就成了一块块深色方框。这里把它们统一换成三档玻璃：
		//   · control → 白 10%（按钮、下拉、输入类控件）
		//   · bubble  → 白 13%（小面积矩形面）
		//   · dark    → 深色 72%（大面积悬浮面板，要压得住背后的文字）
		// 三档都不做 backdrop-filter：背景每帧在动，逐层重新采样会把合成器拖垮，
		// 需要模糊的那几处（输入框、预览卡、diff 卡）在 CSS 里单独写。
		// 纯白面板同样按大面板处理（深色主题里出现纯白基本是插件没跟上主题）。
		const OPAQUE_SURFACES = new Set(['rgb(44, 44, 46)', 'rgb(50, 50, 52)', 'rgb(35, 35, 36)', 'rgb(38, 38, 40)', 'rgb(56, 56, 58)', 'rgb(255, 255, 255)']);

		// HMR / 重复 apply 可能留下多个玻璃层实例，它们各自的 MutationObserver 会一直重写样式。
		// 用一个全局开关统一关闸：只有最后一次安装的那份能动手，其余一律空转。
		const GLASS_GATE = '__dshFlowGlassOn';


		// ------------------------------------------------------------ drag band
		// 插件市场这类"插件自己画的整页"没有提供窗口拖动区：
		// 宿主在对话页、插件页里由页面自己的标题行声明 [data-window-drag]，
		// 市场页没有那一行，于是顶部那 28px 看起来是空的、其实拖不动。
		// 这里在市场页出现时，给顶部那条补一个真正的拖动区；页面一消失就撤掉。
		function installDragBand() {
			let band = null;
			const ensure = () => {
				const market = document.querySelector('[data-dsh-market-root]');
				if (!market) {
					if (band) { band.remove(); band = null; }
					return;
				}
				if (band && band.isConnected) return;
				band = document.createElement('div');
				band.id = 'dsh-flow-dragband';
				band.setAttribute('aria-hidden', 'true');
				band.setAttribute('data-window-drag', '');
				band.style.cssText = [
					'position: fixed', 'top: 0', 'left: 0', 'right: 0',
					'height: var(--dsh-frame-top-clearance, 28px)',
					'z-index: 4', '-webkit-app-region: drag',
					'pointer-events: auto', 'background: transparent',
				].join('; ');
				document.body.appendChild(band);
			};
			const observer = new MutationObserver(ensure);
			observer.observe(document.body, { childList: true, subtree: true });
			ensure();
			return () => {
				observer.disconnect();
				if (band) { band.remove(); band = null; }
			};
		}

		function installGlassPass() {
			const touched = new Set();
			let disposed = false;

			// 上一代实例（热更新/重复 apply）可能已经把元素刷成旧档位的玻璃，
			// 那层 inline 样式不透明，新实例会认不出来。所以动手之前先清一遍。
			// 注意顺序：清扫函数会把闸门关掉（那是给"切回原生"用的），
			// 所以必须清完再开闸，否则下面这次 apply 一进门就被自己关在外面。
			try { stripGlassStyles(); } catch (err) {}
			window[GLASS_GATE] = true;

			// 有些入口挂在 shadow root 里，普通 querySelectorAll 看不到，得递归钻进去。
			const deepQueryAll = (selector, root) => {
				const out = [];
				const walk = (node) => {
					if (!node || !node.querySelectorAll) return;
					try { node.querySelectorAll(selector).forEach((el) => out.push(el)); } catch (err) { /* 忽略非法选择器 */ }
					const hosts = node.querySelectorAll('*');
					for (const el of hosts) {
						if (el.shadowRoot) walk(el.shadowRoot);
					}
				};
				walk(root || document);
				return out;
			};

			const apply = () => {
				if (disposed || !window[GLASS_GATE]) return;
				const areaOfViewport = window.innerWidth * window.innerHeight || 1;
				const area = areaOfViewport;
				const nodes = deepQueryAll('body div, body section, body aside, body header, body footer, body form, body article, body dialog, body button, body select, body input, body textarea, body a, body code, body pre, body kbd, body samp, body li, body [role="button"], body [role="combobox"]');
				for (const el of nodes) {
					if (el.id && el.id.startsWith('dsh-flow-')) continue;
					if (touched.has(el)) continue;
					// 输入框卡片、提问面板由 CSS 规则统一做玻璃（含模糊与内描边），
					// 这里整棵子树都不碰，免得 inline !important 把它们盖掉。
					if (el.hasAttribute('data-composer-card') || el.closest('[data-composer-card]')) continue;
					// 用户气泡同理：样式在 CSS 里统一写，pass 不碰它和它内部。
					if (el.hasAttribute('data-message-bubble') || el.closest('[data-message-bubble]')) continue;
					if (el.closest('[data-question-reply]')) continue;
					// 设置面板里的下拉、数字框、按钮都由 CSS 单独写了底色和描边，
					// 让这里开除它们，否则会被统一刷回 control 档的白 10%。
					if (el.closest('[data-shortcut-modal="settings"]')) continue;
					// 下面这些地方 CSS 已经逐块调好（颜色、模糊、描边都定过稿），
					// 运行时再插一手只会把它们改回粗档位，所以整棵子树都让开：
					// · role=menu 的各种浮层（模型切换、账号菜单）
					// · 文件 diff 预览卡
					if (el.closest('[role="menu"], [data-review-view]')) continue;
					// 会话悬停卡、引用弹层、代码悬停预览：底色由 CSS 静态写死，
					// 运行时再写 inline !important 会把它刷成另一档颜色——而且是在第一帧之后才写，
					// 看到的就是"先是对的、闪一下变另一个色"。所以卡本体和整棵子树都让开。
					if (
						el.matches('[class*="_hoverContent"], [data-quote-popover], [data-changes-hover-preview]') ||
						el.closest('[class*="_hoverContent"], [data-quote-popover], [data-changes-hover-preview]') ||
						el.querySelector(':scope > [class*="_hoverContent"], :scope > [data-quote-popover], :scope > [data-changes-hover-preview]')
					) continue;
					// 模态弹窗由 CSS 定死底色（要挡住背后的整页内容），
					// 这里写的 inline !important 会盖过它，所以整个弹窗节点让开。
					if (el.matches('[role="dialog"][aria-modal="true"]')) continue;
					// 父级铺过玻璃时，只跳过"铺满父级的大块"（继续叠白会把流光洗成死灰）；
					// 气泡这类小块自己还有实色底，得单独处理，否则会一直是深灰方块。
					// 先读背景色，透明就直接跳过——不要提前 getBoundingClientRect，
					// 那会强制同步布局，几百个节点连着来就是卡顿的来源。
					const cs = getComputedStyle(el);
					// 吸顶/固定元素即使底色透明也要算：它们盖在滚动内容上面，
					// 不去管就会让下面的字透上来跟自己的标题叠在一起。
					const stickyish = cs.position === 'sticky' || cs.position === 'fixed';
					const bg = cs.backgroundColor;
					const alphaOnly = /rgba?\(([^)]+)\)/.exec(bg);
					if (alphaOnly) {
						const parts = alphaOnly[1].split(',').map((v) => parseFloat(v));
						const a = parts.length > 3 ? parts[3] : 1;
						if (a < 0.2) {
							// 底色透明的吸附条（页面工具栏、筛选栏）不涂色：
							// 涂了就是一块压在流光背景上的矩形色块，边缘一定露出来。
							// 它之所以和内容重叠，是因为它吸附着不动、下面的正文在滚。
							// 取消吸附即可——它跟着页面滚走，重叠自然消失。
							if (stickyish) unstickTopBar(el);
							continue;
						}
					}
					const glassParent = el.parentElement && el.parentElement.closest('[data-flow-glass]');
					if (glassParent) {
						const pr = glassParent.getBoundingClientRect();
						const er = el.getBoundingClientRect();
						if (pr.width * pr.height > 0 && (er.width * er.height) / (pr.width * pr.height) > 0.6) {
							touched.add(el);
							continue;
						}
					}
					const rect = el.getBoundingClientRect();
					const inlineish = el.tagName === 'CODE' || el.tagName === 'KBD' || el.tagName === 'SAMP' || el.tagName === 'A';
					if (rect.width < (inlineish ? 16 : 40) || rect.height < (inlineish ? 16 : 24)) continue;
					const share = (rect.width * rect.height) / area;
					// 超过视口 45% 的大块交给主题 token（bg-base），不要再盖一层深色玻璃，
					// 否则整个会话区会被压暗，流光看起来"没了"。
					if (share > 0.45) { touched.add(el); continue; }

					let surface = null;
					let alpha = 0;
					let neutralDark = false;
					let translucentDark = false;
					const m = /rgba?\(([^)]+)\)/.exec(bg);
					if (m) {
						const parts = m[1].split(',').map((v) => parseFloat(v));
						alpha = parts.length > 3 ? parts[3] : 1;
						// 应用里的"实色深灰"不止一种：#2C2C2E / #232324 / #353638 ……
						// 只要是不透明的中性深色，一律当成实色面，别拿颜色值逐一列举。
						const [r, g, b] = parts;
						const hi = Math.max(r, g, b);
						const lo = Math.min(r, g, b);
						neutralDark = alpha > 0.85 && hi < 132 && hi - lo <= 20;
						// 还有一类是"半透明黑"：任务板的筛选胶囊、标签这类，底色是 rgba(0,0,0,.3~.5)，
						// 叠在背景上看着就是一块黑。只认明显偏黑且灰阶很近的，别把正常遮罩也算进来。
						translucentDark = !neutralDark && alpha > 0.25 && alpha <= 0.85 && hi < 90 && hi - lo <= 16;
					}
					// 交互控件（按钮、下拉、输入、链接）一律不碰，交给 CSS 定点规则。
					// 这里批量刷是「按计算色猜档位」，猜不出这块到底是侧栏导航项、
					// 别的插件塞进来的按钮，还是顶部的状态胶囊，一刷就多出一层底或一圈边框。
					// 做减法比做加法省事：新面板的观感归 CSS，这套只兜住非控件的实色容器。
					const isControl = el.tagName === 'BUTTON' || el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'A' || el.getAttribute('role') === 'combobox' || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'link';
					if (isControl) continue;
					// 左栏整片交给主题 token（--dsw-specific-sidebar-*），不按"实色面板"刷。
					// 之前闸门失效时这段没跑，修好后它把整条侧栏当成一块深色板刷成了 72% 玻璃。
					if (el.closest('[class*="sidebar"], [class*="sideBar"]')) continue;
					// 顶栏上挂的小浮层（「重启 DSH Desktop」确认框）没有类名，靠 inline 定位
					// 贴在标题栏里，尺寸小，被按气泡档刷成白 13%，字和背后的对话直接叠在一起。
					// 这类高 z-index 的 absolute/fixed 浮层一律交给 CSS 和组件自己。
					if ((cs.position === 'absolute' || cs.position === 'fixed') && parseInt(cs.zIndex, 10) >= 1000) {
						el.setAttribute('data-flow-layer', '1');
						continue;
					}
					// 吸顶/固定的横向长条（页面头、筛选栏）：它下面是要滚动的正文，
					// 用 10%/13% 的白玻璃会让下面的字透上来、和标题叠在一起。
					// 这类只有"实色 + 整条"才改成更实的一档，其它小卡片照旧。
					const isBar = stickyish
						&& rect.width >= (window.innerWidth || 0) * 0.55
						&& rect.height >= 24 && rect.height <= 240;
					if (isBar) {
						// 吸附横带：它下面永远是滚动中的正文，原来的白玻璃会让字透上来。
						// 只对"本来就有底色"的成立；透明的那种已经在上面取消吸附了。
						surface = 'bar';
					} else if (OPAQUE_SURFACES.has(bg) || neutralDark || translucentDark) {
						// 实色容器：小面积当气泡，大面积当深色面板，别把气泡做成无模糊的平片
						if (rect.height <= 160 && rect.width <= 760) surface = 'bubble';
						else surface = share > 0.3 ? 'dark' : 'bubble';
					} else if (alpha > 0.02 && share > 0.2 && (cs.position === 'fixed' || cs.position === 'absolute') && cs.zIndex !== 'auto') {
						// 悬浮的大面积面板：设置抽屉、对话框这类，本来就有底色但太透
						surface = 'dark';
					}
					if (!surface) continue;

					const fills = {
						control: 'rgba(255, 255, 255, 0.10)',
						bubble: 'rgba(255, 255, 255, 0.13)',
						dark: 'rgba(8, 13, 22, 0.72)',
						// 吸顶长条要压得住下面滚上来的正文，所以比 dark 更实。
						bar: 'rgba(8, 13, 22, 0.88)',
					};
					// backdrop-filter 的代价随半径平方增长，而且每层都要重新采样背后的动画背景。
					// 控制件本身就在面板上，模糊几乎没有视觉收益，直接省掉。
					// 背景每帧都在变，backdrop-filter 会让合成器每帧重新采样一遍；
					// 满屏十几层模糊就是"一卡一卡"的来源。这里一律只做半透明填充。
					const blurs = { control: 'none', bubble: 'none', dark: 'none', bar: 'none' };
					el.setAttribute('data-flow-glass', '');
					// 玻璃面板该有的一道上沿高光：1px 极淡的白线，不改变填充色。
					// 只给小块（气泡、卡片）用。大面板的上沿横跨整个窗口，
					// 那 1px 会变成一条贯穿界面的亮线，看着像裂缝，所以大面积一律不加。
					const smallish = rect.width <= 900 && rect.height <= 400;
					if (surface === 'bubble' || (smallish && (surface === 'dark' || surface === 'bar'))) {
						el.style.setProperty('box-shadow', 'inset 0 1px 0 rgba(255, 255, 255, 0.07)', 'important');
					}
					el.style.setProperty('background-color', fills[surface], 'important');
					el.style.setProperty('background-image', 'none', 'important');
					// 输入框整条会压在聊天内容上，半透明就会透出背后的文字。
					// 只给它单独做一次模糊（一个元素、面积有限），既挡住文字又不影响整机流畅。
					const blurValue = blurs[surface];
					el.style.setProperty('backdrop-filter', blurValue, 'important');
					el.style.setProperty('-webkit-backdrop-filter', blurValue, 'important');
					// 顶部入口按钮下面常垫着一层黑色底（插件自己加的包装层），
					// 直接把父层底色抹掉，否则圆角外面会露出黑方块。
					if (el.closest('header') && el.parentElement && el.parentElement !== document.body) {
						const pcs = getComputedStyle(el.parentElement);
						if (/rgba?\(/.test(pcs.backgroundColor) && !/,\s*0\)/.test(pcs.backgroundColor)) {
							el.parentElement.style.setProperty('background-color', 'transparent', 'important');
							el.parentElement.style.setProperty('background-image', 'none', 'important');
						}
					}
					// 控制件保留自己的细边，只把颜色压成一层白线；没有边框的就不加。
					if (surface === 'control' && cs.borderTopWidth !== '0px') {
						el.style.setProperty('border-color', 'rgba(255, 255, 255, 0.14)', 'important');
					}
					touched.add(el);
				}

				// 这里不再有「按文字认元素」的补丁。
				// 以前为了让顶部那排插件按钮和 OpenMotion 入口别再是黑底，曾用
				// querySelectorAll('header button') 和文字匹配 'OpenMotion' 硬刷一遍，
				// 结果是侧栏导航项、状态胶囊被刷出多余的底和边框。
				// 现在所有交互控件都在上面的循环里整体跳过，观感统一交给 CSS 定点规则。

				// 输入框（composer）不再在这里处理：它已经不是 textarea，
				// 而是 [data-composer-card] 卡片，玻璃和模糊由 CSS 那组规则统一负责。
			};

			// 被我们取消吸附的元素：记录原始 inline 值，卸载时逐条还原。
			const unstuck = new Map();
			const unstickTopBar = (el) => {
				if (unstuck.has(el)) return;
				const rect = el.getBoundingClientRect();
				const vh = window.innerHeight || 0;
				const vw = window.innerWidth || 0;
				// 只处理"贴在视口顶部、横跨大半个窗口、又不高"的那种整条横带。
				// 底部常驻的输入区、整屏对话框、标题栏都落不进这个范围。
				// 吸附条不一定贴着视口顶：滚动容器里的吸顶头可能停在任意高度
				// （插件市场那条是 top=188）。判据改成"在上半屏、够宽、够矮、没贴底"，
				// 这样常驻在底部的输入区（贴底）不会被误伤。
				if (!(rect.top < vh * 0.6 && rect.bottom <= vh - 24 && rect.width >= vw * 0.55 && rect.height >= 24 && rect.height <= 260)) return;
				if (el.tagName === 'HEADER' || el.closest('header')) return;
				// 必须真的处在一个可滚动的容器里，否则它吸附的可能是应用外框。
				let p = el.parentElement;
				let scrollable = false;
				for (let i = 0; i < 6 && p && p !== document.body; i++, p = p.parentElement) {
					const oy = getComputedStyle(p).overflowY;
					if (oy === 'auto' || oy === 'scroll') { scrollable = true; break; }
				}
				if (!scrollable) return;
				unstuck.set(el, { position: el.style.getPropertyValue('position'), priority: el.style.getPropertyPriority('position'), top: el.style.getPropertyValue('top') });
				el.style.setProperty('position', 'static', 'important');
				el.style.setProperty('top', 'auto', 'important');
				// 留个记号：排查时能直接数出这一轮到底认到了几条。
				el.setAttribute('data-flow-unstuck', '1');
			};

			let scheduledId = 0;
			const schedule = () => {
				if (scheduledId || disposed) return;
				// 全量扫一遍不算便宜，DOM 连续变动时合并成一次，200ms 后再扫。
				scheduledId = window.setTimeout(() => {
					scheduledId = 0;
					apply();
				}, 200);
			};

			// 只在 DOM 结构变化后重扫（开面板、切会话），不监听 style，避免自己触发自己

			const observer = new MutationObserver(schedule);
			observer.observe(document.body, { childList: true, subtree: true });
			apply();

			return () => {
				disposed = true;
				if (window[GLASS_GATE] !== false) window[GLASS_GATE] = false;
				observer.disconnect();
				for (const el of touched) {
					el.style.removeProperty('background-color');
					el.style.removeProperty('background-image');
					el.style.removeProperty('box-shadow');
					el.style.removeProperty('backdrop-filter');
					el.style.removeProperty('-webkit-backdrop-filter');
					el.style.removeProperty('border-color');
					el.removeAttribute('data-flow-glass');
				}
				touched.clear();
				for (const [el, prev] of unstuck) {
					el.removeAttribute('data-flow-unstuck');
					if (prev.position) el.style.setProperty('position', prev.position, prev.priority || '');
					else el.style.removeProperty('position');
					el.style.removeProperty('top');
				}
				unstuck.clear();
				for (const el of document.querySelectorAll('[data-flow-layer]')) el.removeAttribute('data-flow-layer');
			};
		}

		// 兜底清扫：不管玻璃层是怎么装的、有没有被回收，切到原生主题时把这些痕迹一次抹掉。
		const GLASS_VALUES = new Set(['rgba(8, 13, 22, 0.72)', 'rgba(255, 255, 255, 0.10)', 'rgba(255, 255, 255, 0.13)']);
		function stripGlassStyles() {
			window[GLASS_GATE] = false;
			// 覆盖所有可能在玻璃层里被改过的节点：容器、按钮、下拉、输入框都在内。
			const nodes = document.querySelectorAll('body *');
			for (const el of nodes) {
				const bg = el.style.backgroundColor;
				if (!bg || !GLASS_VALUES.has(bg)) continue;
				el.style.removeProperty('background-color');
				el.style.removeProperty('background-image');
				el.style.removeProperty('box-shadow');
				el.style.removeProperty('backdrop-filter');
				el.style.removeProperty('-webkit-backdrop-filter');
				el.style.removeProperty('border-color');
				el.removeAttribute('data-flow-glass');
			}
		}

		// ------------------------------------------------------------------ apply
		function injectStyle() {
			const el = document.createElement('style');
			el.id = STYLE_ID;
			el.textContent = CSS;
			document.head.appendChild(el);
			return () => el.remove();
		}

		function apply(ctx) {
			let disposed = false;
			const cleanups = [];
			const listeners = new Set();

			// 唯一真相就是插件自己的开关：没记录 = 关。不替新用户擅自改掉界面。
			const saved = readPref();
			let on = saved === true;
			// 读到「没记录」不等于用户选过关：页面刚起来时存储可能还没挂上，
			// 所以启动时再补读两次（下一帧 + load），之后就完全按状态走，不轮询。
			let pref = 'system';
			try { pref = String(ctx.theme.getTheme().preference || 'system'); } catch (err) { pref = 'system'; }
			let layer = null;
			let glassOff = null;

			const notify = () => {
				for (const fn of Array.from(listeners)) {
					try { fn(); } catch (err) { /* 单个订阅抛错不影响其余 */ }
				}
			};
			const subscribe = (fn) => {
				listeners.add(fn);
				return () => { listeners.delete(fn); };
			};

			const ensureLayer = () => {
				if (disposed || layer) return;
				try {
					layer = mountFlowLayer();
					layer.start();
				} catch (err) {
					layer = null;
					console.warn('[flow-skin] background layer failed:', err && err.message);
				}
			};
			const dropLayer = () => {
				if (!layer) return;
				try { layer.dispose(); } catch (err) { /* 单个清理失败不影响其余 */ }
				layer = null;
			};

			let dragBandOff = null;
			const ensureDragBand = () => {
				if (disposed || dragBandOff) return;
				try {
					dragBandOff = installDragBand();
				} catch (err) {
					dragBandOff = null;
				}
			};
			const dropDragBand = () => {
				if (!dragBandOff) return;
				try { dragBandOff(); } catch (err) { /* 忽略 */ }
				dragBandOff = null;
			};

			const ensureGlass = () => {
				if (disposed || glassOff) return;
				try {
					glassOff = installGlassPass();
				} catch (err) {
					glassOff = null;
					console.warn('[flow-skin] glass pass failed:', err && err.message);
				}
			};
			const dropGlass = () => {
				if (glassOff) {
					try { glassOff(); } catch (err) { /* 忽略 */ }
					glassOff = null;
				}
				stripGlassStyles();
			};

			const arm = () => {
				if (on) {
					ensureLayer();
					ensureGlass();
					ensureDragBand();
				} else {
					dropGlass();
					dropLayer();
					dropDragBand();
				}
			};

			const setSkin = (next, persist) => {
				if (disposed) return;
				on = next === true;
				if (persist) writePref(on);
				document.documentElement.setAttribute('data-flow-skin', on ? 'on' : 'off');
				arm();
				notify();
			};

			ctx.effect(() => () => {
				disposed = true;
				listeners.clear();
				dropGlass();
				dropLayer();
				dropDragBand();
				restoreNativeRow();
				for (let i = cleanups.length - 1; i >= 0; i -= 1) {
					try { cleanups[i](); } catch (err) { /* 单项清理失败不影响其余 */ }
				}
				try { document.documentElement.removeAttribute('data-flow-skin'); } catch (err) { /* 忽略 */ }
			});

			// 样式：开关只看 data-flow-skin，一个属性决定全部，不再和主题服务抢 setTheme。
			cleanups.push(injectStyle());
			cleanups.push(injectTokenStyle());

			document.documentElement.setAttribute('data-flow-skin', on ? 'on' : 'off');
			arm();
			console.info('[flow-skin] boot', 'on=' + on, 'pref=' + pref, 'saved=' + String(saved));

			// 宿主主题变了（用户点我们画的三张卡、或在别处改了设置），同步高亮。
			try {
				const offTheme = ctx.on('theme/change', (snapshot) => {
					const next = String((snapshot && snapshot.preference) || 'system');
					if (next === pref) return;
					pref = next;
					notify();
				});
				if (typeof offTheme === 'function') cleanups.push(offTheme);
			} catch (err) { /* 没有主题服务时行里只会高亮流光 */ }

			// 宿主原生外观行（浅色/深色/跟随系统）已经被下面这组取代，把它藏掉。
			// 判据是"这一格里有没有 aria-pressed 按钮、有没有我们的卡片"，不靠位置、
			// 不靠类名哈希；认不出来就什么也不藏，最坏是两行并排。
			const hiddenRows = [];
			const hideNativeRow = () => {
				const host = document.querySelector('[data-slot="settings.general.item"]');
				if (!host) return;
				for (const cell of Array.from(host.children)) {
					if (!cell || !cell.style) continue;
					if (cell.querySelector('.flow-skin-cube')) continue;
					if (!cell.querySelector('button[aria-pressed]')) continue;
					if (cell.style.display === 'none') continue;
					cell.style.display = 'none';
					hiddenRows.push(cell);
				}
			};
			const restoreNativeRow = () => {
				for (const cell of hiddenRows.splice(0)) {
					try { cell.style.removeProperty('display'); } catch (err) { /* 忽略 */ }
				}
			};

			// 设置页里的这一组走官方槽位注册，不读别人的样式表，也不伪造点击区域。
			try {
				if (!ctx.slots || typeof ctx.slots.inject !== 'function') {
					console.warn('[flow-skin] slots service is not available; settings row skipped');
				} else {
					const Row = createSettingsRow({
						subscribe,
						hideNativeRow,
						restoreNativeRow,
						get: () => (on ? '1|' : '0|') + pref,
						theme: ctx.theme,
						pick: (kind) => {
							if (kind === 'flow') {
								setSkin(true, true);
								if (pref !== 'dark') ctx.theme.setTheme('dark');
								return;
							}
							setSkin(false, true);
							if (pref !== kind) ctx.theme.setTheme(kind);
						},
					});
					if (Row) {
						const off = ctx.slots.inject('settings.general.item', () => ctx.slots.register({
							name: 'settings.general.item',
							id: 'flow-skin',
							order: 10,
						}, Row));
						if (typeof off === 'function') cleanups.push(off);
					}
				}
			} catch (err) {
				console.warn('[flow-skin] settings row unavailable:', err && err.message);
			}
		}

		function injectTokenStyle() {
			const nl = String.fromCharCode(10);
			const tab = String.fromCharCode(9);
			const decls = [];
			for (const name of Object.keys(TOKENS)) {
				decls.push(tab + name + ': ' + TOKENS[name] + ' !important;');
			}
			const selector = 'html:root[data-flow-skin="on"],' +
				'html:root[data-flow-skin="on"] body,' +
				'html:root[data-flow-skin="on"] #root > div';
			const el = document.createElement('style');
			el.id = STYLE_ID + '-tokens';
			el.textContent = selector + ' {' + nl + decls.join(nl) + nl + '}' + nl;
			document.head.appendChild(el);
			return () => el.remove();
		}

		// 外观那一组：浅色 / 深色 / 流光 / 跟随系统，四选一。
		// 宿主的外观行是写死三项、也没有"再注册一张卡"的入口，所以这一组由插件自己画，
		// 同时把宿主那行藏掉（由组件挂载后的 hideNativeRow 做，卸载时还原）。
		// 选中前三个 = 写宿主的主题偏好；选中流光 = 开皮肤，并把底色定在深色，
		// 因为皮肤整套变量是按深色方案给的，浅色底下那些没被接管的静态色会漏出来。
		function createSettingsRow(api) {
			let React = null;
			try { React = require('react'); } catch (err) { React = null; }
			if (!React || typeof React.createElement !== 'function' || typeof React.useSyncExternalStore !== 'function') {
				return null;
			}
			const theme = api.theme;
			if (!theme || typeof theme.setTheme !== 'function' || typeof theme.getTheme !== 'function') {
				return null;
			}
			const h = React.createElement;
			let zh = true;
			try {
				const lang = String(document.documentElement.getAttribute('lang') || navigator.language || 'zh').toLowerCase();
				zh = lang.indexOf('zh') === 0;
			} catch (err) { zh = true; }

			const svg = (children) => h('svg', {
				width: 20, height: 20, viewBox: '0 0 20 20', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
				'aria-hidden': 'true',
			}, children);
			const ICONS = {
				light: svg([h('circle', { key: 'c', cx: 10, cy: 10, r: 4 }),
					h('path', { key: 'r', d: 'M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6L16 16M16 4l-1.4 1.4M5.4 14.6L4 16' })]),
				dark: svg([h('path', { key: 'm', d: 'M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7z' })]),
				system: svg([h('rect', { key: 'r', x: 2.5, y: 3.5, width: 15, height: 11, rx: 2.5 }),
					h('path', { key: 's', d: 'M1.5 17.5h17' })]),
				// 流光用的是原版那条双波浪线（24×24 画布，1.7 描边，第二条 55% 透明）。
				flow: h('svg', {
					width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none',
					stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
					'aria-hidden': 'true',
				}, [
					h('path', { key: 'a', d: 'M3 9.2c2.1-2.4 4.2-2.4 6.3 0s4.2 2.4 6.3 0 3.2-1.9 5.4-.4' }),
					h('path', { key: 'b', d: 'M3 15.4c2.1-2.4 4.2-2.4 6.3 0s4.2 2.4 6.3 0 3.2-1.9 5.4-.4', opacity: 0.55 }),
				]),
			};
			const OPTIONS = [
				{ id: 'light', label: zh ? '浅色' : 'Light', icon: ICONS.light },
				{ id: 'dark', label: zh ? '深色' : 'Dark', icon: ICONS.dark },
				{ id: 'flow', label: zh ? '流光' : 'Flow', icon: ICONS.flow },
				{ id: 'system', label: zh ? '跟随系统' : 'System', icon: ICONS.system },
			];

			return function FlowAppearanceRow() {
				const snap = React.useSyncExternalStore(api.subscribe, api.get, api.get);
				const active = snap.indexOf('1|') === 0 ? 'flow' : snap.slice(2);
				if (typeof React.useEffect === 'function') {
					// 每次渲染后都对齐一次：宿主主题变化时原生那行会重渲染，
					// 但 React 复用同一个节点，行内 style 一般不会丢，这里只是兜底。
					React.useEffect(() => {
						document.documentElement.setAttribute('data-flow-appearance', 'ours');
						api.hideNativeRow();
					});
					React.useEffect(() => () => {
						document.documentElement.removeAttribute('data-flow-appearance');
						api.restoreNativeRow();
					}, []);
				}
				return h('div', { className: 'flow-skin-group' },
					h('div', { className: 'flow-skin-title' }, zh ? '外观' : 'Appearance'),
					h('div', { className: 'flow-skin-row' },
						OPTIONS.map((opt) => h('button', {
							key: opt.id,
							type: 'button',
							className: opt.id === active ? 'flow-skin-cube flow-skin-cube-on' : 'flow-skin-cube',
							'aria-pressed': opt.id === active ? 'true' : 'false',
							onClick: () => api.pick(opt.id),
						}, opt.icon, opt.label))
					)
				);
			};
		}

		return { inject: ['slots', 'theme'], apply };
	},
};

// 加载器可能比本脚本晚就位（"immediately" 抢先注入时就撞上过），
// 所以不能直接 window.__ModuleLoader__.load()：先等它出现，再注册。
(function bootstrap() {
	const register = () => {
		try {
			window.__ModuleLoader__.load(pluginDef);
		} catch (err) {
			/* 注册失败交给下面的重试兜底 */
		}
	};
	if (window.__ModuleLoader__) {
		register();
		return;
	}
	let tries = 0;
	const timer = setInterval(() => {
		tries += 1;
		if (window.__ModuleLoader__) {
			clearInterval(timer);
			register();
			return;
		}
		if (tries >= 200) {
			clearInterval(timer);
		}
	}, 50);
})();
