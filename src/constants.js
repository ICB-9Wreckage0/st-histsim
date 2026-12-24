export const NS = '历史人物创作状态';

// 旧脚本的存储名, 只用来读取旧记录
export const APP = 'histsim';

export const STAGES = ['Idea', 'Sketching', 'Drafting', 'Revising', 'Finalizing', 'Completed', 'Published'];

export const STAGE_LABEL = {
  Idea: '构思中', Sketching: '草图/大纲', Drafting: '初稿中',
  Revising: '修改中', Finalizing: '定稿中', Completed: '已完成未发表', Published: '已发表/首演/展出',
};

export const TYPE_ICON = {
  Composer: '🎵', Painter: '🎨', Writer: '✍️', Poet: '📜', Playwright: '🎭', Other: '👤',
};

// "阶段"标签旁问号提示的内容: 只是给你一个参考性的完整流程说明, 不是程序内部真正在用的枚举
// (程序内部的 stage 字段还是固定的 Idea/Sketching/Drafting/Revising/Finalizing/Completed/Published 七档,
// 这里只是按创作者类型换一套更具体的说法帮助你理解每个阶段大概对应什么)。
export const TYPE_STAGE_HINT = {
  Composer: '音乐家: 构思 / 素材收集 / 草稿 / 配器 / 修改 / 排练 / 首演 / 已发表',
  Painter: '画家: 构思 / 搜集参考 / 构图 / 起稿 / 铺色 / 绘制 / 修改 / 装裱 / 展出',
  Writer: '作家: 构思 / 查资料 / 大纲 / 初稿 / 修改 / 定稿 / 投稿 / 校样 / 出版',
  Poet: '诗人: 构思 / 采风取材 / 草稿 / 修改打磨 / 定稿 / 投稿 / 发表',
  Playwright: '剧作家: 构思 / 大纲 / 分幕草稿 / 排练本修改 / 定稿 / 排演 / 首演',
  Other: '构思 / 草图或大纲 / 初稿 / 修改 / 定稿 / 已完成 / 发表或首演',
};

export const TYPE_LABEL_CN = {
  Composer: '音乐家', Painter: '画家', Writer: '作家', Poet: '诗人', Playwright: '剧作家', Other: '创作者',
};

export const CHANGE_TYPE_LABEL = {
  style: '创作风格', philosophy: '创作理念', finance: '财富状况', hobby: '爱好', residence: '居所/搬迁', other: '重大转折',
};

// "查看状态"卡片可选字段: key -> 显示名 (供模板编辑器的下拉框使用)
export const TEMPLATE_CATEGORIES = [
  {
    key: 'identity_extra', label: '身份补充',
    fields: [
      { key: 'job', label: '工作', icon: '🛠️', color: '#0369a1' },
      { key: 'rank', label: '职位/官爵', icon: '🎖️', color: '#eab308' },
    ],
  },
  {
    key: 'creative', label: '创作',
    fields: [
      { key: 'considering', label: '创作方向', icon: '🎯', color: '#f59e0b' },
      { key: 'struggle', label: '困扰', icon: '⚡', color: '#ef4444' },
      { key: 'aesthetic_stance', label: '创作观念', icon: '🖋️', color: '#a855f7' },
      { key: 'habits', label: '癖好', icon: '🌀', color: '#a855f7' },
      { key: 'recent_completion', label: '最近完成', icon: '✅', color: '#22c55e' },
      { key: 'next_plan', label: '计划', icon: '📌', color: '#22c55e' },
    ],
  },
  {
    key: 'social', label: '社交/公众',
    fields: [
      { key: 'social', label: '人际', icon: '🤝', color: '#38bdf8' },
      { key: 'public_status', label: '公众状态', icon: '📰', color: '#38bdf8' },
    ],
  },
];

// 扁平化列表, 按 TEMPLATE_CATEGORIES 里的顺序排好, 供旧逻辑(比如按 key 查默认图标/颜色)使用
export const TEMPLATE_FIELD_OPTIONS = TEMPLATE_CATEGORIES.flatMap(c => c.fields);

// 每个字段的默认提取规则原文——"自定义提示词"输入框默认就预填这段, 用户可以直接在这个基础上改,
// 而不是对着一个空输入框和一句"用默认规则"的占位提示猜里面到底写了什么。
export const DEFAULT_FIELD_PROMPTS = {
  age: '角色此刻的年龄。只写年龄本身，格式类似"27岁"，只记录文本中明确提到、或能通过语境合理推算出的，没有依据就留空，不要凭空编一个数字。外貌/长相描述不要写进这个字段，那些放在 appearance 字段里。',
  appearance: '角色此刻的外表/长相/衣着打扮的简短描述(不含年龄本身)，只记录文本中体现出的具体细节，不要用你对该历史人物"整体形象"的认知去补全。',
  location: '角色此刻所在的具体地点/居所。只记录文本中明确提到的，不要用你对该历史人物生平的了解去补全。',
  occupation_status: '角色此刻的处境/生活状态，一句话概括(比如经济状况、健康状况、社会地位的变化)，只依据本次剧情文本。',
  job: '角色此刻具体从事的工作/职业(比如"教堂管风琴师"、"报社乐评专栏作者"、"私人音乐教师")，只记录文本中明确提到的，跟"当前处境"不同——这个字段只写职业本身，不写生活状态描述。',
  rank: '角色此刻拥有的具体职位/官职/头衔/爵位(如果有)，比如"宫廷乐师"、"某某学院院士"、"男爵"、"教区总管"，只记录文本中明确提到的正式称号或职务，没有就留空，不要凭身份猜一个头衔。',
  considering: '创作方向/主题/风格倾向(例如"想写一篇关于乡村生活的短篇"、"尝试更轻盈的配器")，不是具体作品标题；只有当角色本人在文本中明确说出了确切标题时，才把标题写进这个字段，并在前面注明"(已有标题)"。',
  struggle: '角色此刻在创作上具体卡在哪，必须来自文本中的明确或强烈暗示，没有就留空，不要编造空洞描述。',
  aesthetic_stance: '角色此刻表现出的创作观念/审美立场，只记录文本中体现出的，不要用你对该历史人物"整体形象"的认知去补全。',
  habits: '只记录有一定持续性、能被反复观察到的性格化癖好/习惯性动作/口头禅/仪式性小动作，用逗号分隔的短语列出。明确排除单纯的应激反应、下意识的生理性反应或情绪化瞬间动作(比如"紧攥拳头""发抖""屏住呼吸"这类不算，除非文本明确交代这是这个人一贯、反复出现的行为模式，不只是这一刻情绪激动下的本能反应)。严禁把你所知道的、这个人物未来/晚年才会有的癖好写进来。',
  recent_completion: '只记录剧情时间线上大致半年以内刚完成的作品或阶段性成果；如果文本里找不到符合"最近"这个语境的内容，就把这个字段留空，不要拿很久以前(几年前)就已经完成的旧作品填充这个字段。',
  next_plan: '角色此刻短期内打算做的事，只依据文本内容，不代表一定会发生，不要写成必然结果。',
  social: '角色此刻的人际往来/关系变化，记录具体的互动对象和关系状态，只依据文本中体现出的内容。',
  public_status: '角色此刻的公众评价/外界关注度，只记录文本中体现出的内容，不要用你对该历史人物后世评价的了解去补全。',
};

export function getFieldPrompt(key, s) {
  const custom = s && s.fieldPrompts && s.fieldPrompts[key];
  return (custom && String(custom).trim()) || DEFAULT_FIELD_PROMPTS[key] || '';
}

// 这三个字段固定显示在【历史人物】基础信息块里(不受模板勾选控制, 一直显示), 所以不放进
// TEMPLATE_CATEGORIES 可勾选列表里(放进去勾上就会跟基础信息块重复)。但 AI 提取时依然需要
// 这三个字段的规则说明, 所以单独在这里列一份, 提示词生成时会跟 TEMPLATE_FIELD_OPTIONS 合并用。
export const BASE_FIELD_KEYS = ['age', 'appearance', 'location', 'occupation_status'];

export function findFieldMeta(key, customFields) {
  return TEMPLATE_FIELD_OPTIONS.find(f => f.key === key)
    || (customFields || []).find(f => f.key === key);
}

export function defaultTemplate() {
  // 默认全部勾选, 只排除这三个(职位/官爵、癖好、困扰)；只存 key, 图标/颜色/标签现查
  const excludeKeys = new Set(['rank', 'habits', 'struggle']);
  return TEMPLATE_FIELD_OPTIONS.filter(f => !excludeKeys.has(f.key)).map(f => f.key);
}

/**
 * 取当前实际生效的模板。过滤掉 BASE_FIELD_KEYS(年龄/所在地/当前处境)——
 * 这三个字段已经固定显示在【历史人物】基础信息块里, 旧版本一度允许把它们也加进模板,
 * 如果用户当时勾选保存过, 这里自动过滤掉, 不然会跟基础信息重复显示。
 */
/**
 * 模板现在是"多版本"的: s.templatePresets 是一个数组, 每项 {id, name, template}。
 * 永远保证有一个 id='default' 的"默认版本"存在。每个角色(f.templatePresetId)可以单独指定
 * 用哪个版本, 不指定就用默认版本。
 * 向下兼容: 老版本只有单一的 s.displayTemplate, 第一次读取时自动当成"默认版本"的内容,
 * 不需要用户手动迁移, 也不会立刻写回存储(只在真的保存模板设置时才会真正写成新结构)。
 */
export function getTemplatePresets(s) {
  if (Array.isArray(s.templatePresets) && s.templatePresets.length) {
    if (s.templatePresets.some(p => p.id === 'default')) return s.templatePresets;
    return [{ id: 'default', name: '默认版本', template: defaultTemplate() }, ...s.templatePresets];
  }
  return [{ id: 'default', name: '默认版本', template: (s.displayTemplate && s.displayTemplate.length) ? s.displayTemplate : defaultTemplate() }];
}

export function getPresetById(s, id) {
  const presets = getTemplatePresets(s);
  return presets.find(p => p.id === id) || presets.find(p => p.id === 'default') || presets[0];
}

// 兼容两种存储格式: 新格式是纯 key 字符串数组; 旧格式(v2.21及之前)是完整对象数组{key,label,icon,color}。
// 统一摊平成纯 key 数组, 图标/颜色/标签一律现查, 不再相信数组里可能存着的旧快照值。
export function normalizeTemplateKeys(raw) {
  return (raw || []).map(t => (typeof t === 'string' ? t : (t && t.key))).filter(Boolean);
}

export function getActiveTemplate(s, presetId) {
  const preset = presetId ? getPresetById(s, presetId) : getPresetById(s, 'default');
  const rawKeys = normalizeTemplateKeys(preset && preset.template);
  const keys = (rawKeys.length ? rawKeys : normalizeTemplateKeys(defaultTemplate()))
    .filter(k => !BASE_FIELD_KEYS.includes(k));
  const finalKeys = keys.length ? keys : normalizeTemplateKeys(defaultTemplate());
  // 图标/颜色/标签现查: 内置字段查 TEMPLATE_FIELD_OPTIONS(改代码里的默认颜色, 所有人立刻生效,
  // 不需要重新打开模板设置再保存一次); 自定义字段查 s.customFields(改名字/颜色同理立刻生效)。
  return finalKeys.map(k => findFieldMeta(k, s.customFields)).filter(Boolean);
}

// 给定一个具体的人物记录, 按它身上记的 templatePresetId 取它实际该用的模板(没指定就用默认版本)
export function getActiveTemplateForFigure(s, f) {
  return getActiveTemplate(s, f && f.templatePresetId);
}

export const DEFAULT_SETTINGS = {
  enabled: true,
  interval: 2,
  maxWindowFloors: 40,
  maxTimelineLen: 5,
  followFloorTime: true, // 故事时间自动跟随楼层里的时间标记
  autoTimeline: true,    // 人物出场后自动补历史时间线
  maxInject: 6,          // 一次最多把几个人物的资料交给 AI
  temperature: 0.5,
  source: 'tavern',
  displayTemplate: defaultTemplate(), // "查看状态"卡片要显示哪些字段, 用户可在模板编辑器里自定义
  theme: 'dark', // 'dark' | 'light', 悬浮岛/侧滑面板自己的日夜模式, 独立于酒馆本身的主题
  accentColorLight: '#d9b969', // 日间模式默认强调色: 淡金色
  accentColorDark: '#6d28d9',  // 夜间模式默认强调色: 暗紫色
  accentPresets: [], // 保存下来的配色方案(十六进制颜色数组), 在设置里点色块可以快速套用
  fieldPrompts: {}, // 每个字段的自定义提取要求, key 是字段名(如 habits/recent_completion), value 是追加给AI的自定义说明文字
  customFields: [], // 用户自己添加的自定义字段, 每项 {key,label,icon,color,prompt}
  templatePresets: [], // 模板的多个版本, 每项 {id,name,template}; 为空时会自动用 displayTemplate 当"默认版本"
  endpoints: {
    openai: { url: 'https://api.openai.com/v1', key: '', model: '' },
    claude: { url: 'https://api.anthropic.com/v1', key: '', model: '' },
    gemini: { url: 'https://generativelanguage.googleapis.com/v1beta', key: '', model: '' },
  },
};
