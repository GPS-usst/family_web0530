module.exports = {
  version: 1,
  categories: ['工资', '理财', '借款', '其他'],
  defaults: { incomeCategory: '其他' },
  classifyRules: {
    keywordRules: [
      { keywords: ['工资', '薪水', '薪资', '发工资', '月薪'], category: '工资' },
      { keywords: ['理财', '收益', '分红', '利息', '基金赎回', '股息'], category: '理财' },
      { keywords: ['借款', '借入', '贷款到账', '周转金'], category: '借款' }
    ]
  }
};
