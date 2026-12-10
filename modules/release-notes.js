// 37°NAV — 版本更新记录数据
export const RELEASE_NOTES = {
  '1.0.0': {
    version: '1.0.0',
    date: '2026',
    title: '37°NAV 全新启航',
    subtitle: '轻盈、通透、高颜值的沉浸式个人导航桌面',
    highlights: [
      {
        title: '自由网格桌面与分类侧边栏',
        description: '支持多尺寸磁贴、桌面文件夹、拖拽自动补位排序，以及 30 个预设线性分类图标与分类管理器。',
      },
      {
        title: '智能排序 Dock 与多源高清图标引擎',
        description: '底部 Dock 支持镜面倒影、波浪缩放、点击频次排序与置顶固定；内置 12+ 高清图标与矢量品牌自动抓取评分。',
      },
      {
        title: '专业天气与多功能日历',
        description: '融合实时天气预警、8 天预报、逐小时多维曲线与 8 大气象可视化卡片；日历内置农历节气、放假倒计时与日程备忘。',
      },
      {
        title: '专注效率与高度自定义',
        description: '内置番茄钟和便签、待办清单、环境白噪音、自由拖拽布局与自定义搜索框/时钟尺寸，支持一键导入导出备份。',
      },
    ],
  },
};

export function getWhatsNewNotes(version) {
  if (version && RELEASE_NOTES[version]) return RELEASE_NOTES[version];
  const keys = Object.keys(RELEASE_NOTES);
  return keys.length ? RELEASE_NOTES[keys[keys.length - 1]] : null;
}
