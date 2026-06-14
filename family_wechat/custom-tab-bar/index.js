Component({
  data: {
    selected: 0,
    hidden: false,
    list: [
      { pagePath: '/pages/entry/entry', text: '录入', icon: '✏️' },
      { pagePath: '/pages/records/records', text: '记录', icon: '📋' },
      { pagePath: '/pages/analysis/analysis', text: '分析', icon: '📊' }
    ]
  },

  attached() {
    this.setData({ hidden: false });
  },

  methods: {
    switchTab(e) {
      const index = Number(e.currentTarget.dataset.index);
      const item = this.data.list[index];
      if (!item) return;
      this.setData({ selected: index, hidden: false });
      wx.switchTab({
        url: item.pagePath,
        fail: (err) => {
          console.error('switchTab failed', err);
        }
      });
    }
  }
});
