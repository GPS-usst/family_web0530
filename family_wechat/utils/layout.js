const TAB_BAR_PX = 50;

function getNavTop(extraGap) {
  const userRowPx = 48;
  const gap = extraGap != null ? extraGap : 8;
  try {
    const menu = wx.getMenuButtonBoundingClientRect();
    if (menu && menu.bottom) {
      return menu.bottom + gap + userRowPx;
    }
    const sys = wx.getSystemInfoSync();
    return (sys.statusBarHeight || 20) + 44 + userRowPx;
  } catch (e) {
    return 64 + userRowPx;
  }
}

function getMenuCapsule() {
  try {
    return wx.getMenuButtonBoundingClientRect();
  } catch (e) {
    return { width: 87, height: 32, right: 0, left: 0, top: 0, bottom: 0 };
  }
}

function getWindowMetrics() {
  try {
    const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const safeBottom = info.safeArea ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0;
    return {
      windowHeight: info.windowHeight || info.screenHeight || 667,
      tabBarPx: TAB_BAR_PX + safeBottom,
      safeBottom
    };
  } catch (e) {
    return { windowHeight: 667, tabBarPx: TAB_BAR_PX, safeBottom: 0 };
  }
}

/** 真机 scroll-view 需明确高度，避免 flex height:0 导致内容不可见 */
function getPageScrollHeight(navTop) {
  const { windowHeight, tabBarPx } = getWindowMetrics();
  const top = navTop != null ? navTop : getNavTop();
  return Math.max(280, Math.floor(windowHeight - top - tabBarPx));
}

function applyPageLayout(page, navTop) {
  const top = navTop != null ? navTop : getNavTop();
  page.setData({
    navTop: top,
    scrollHeight: getPageScrollHeight(top)
  });
}

function applyRecordsLayout(page) {
  const top = getNavTop();
  const scrollHeight = getPageScrollHeight(top);
  const listScrollHeight = Math.max(200, scrollHeight - 130);
  page.setData({
    navTop: top,
    scrollHeight,
    listScrollHeight
  });
}

function showTabBar(page, selected) {
  if (!page || typeof page.getTabBar !== 'function') return;
  const apply = (tabBar) => {
    if (!tabBar) return;
    const patch = { hidden: false };
    if (typeof selected === 'number') patch.selected = selected;
    tabBar.setData(patch);
  };
  const tabBar = page.getTabBar();
  if (tabBar) {
    apply(tabBar);
  } else {
    wx.nextTick(() => apply(page.getTabBar()));
  }
}

module.exports = {
  getNavTop,
  getMenuCapsule,
  getWindowMetrics,
  getPageScrollHeight,
  applyPageLayout,
  applyRecordsLayout,
  showTabBar
};
