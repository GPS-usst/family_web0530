module.exports = {
  version: 2,
  categories: {
    日常生活支出: ['餐饮', '房租', '水电煤', '交通', '其他生活消费'],
    生活品质提升: ['娱乐', '购物', '旅行', '其他文化类消费'],
    储蓄投资: ['理财', '还债', '人情往来', '其他储蓄投资']
  },
  defaults: {
    category: '其他生活消费',
    parentCategory: '日常生活支出'
  },
  classifyRules: {
    itemRules: [
      { keywords: ['外卖', '早餐', '午餐', '晚餐', '餐饮', '吃饭', '餐厅'], category: '餐饮' },
      { keywords: ['房租', '租金', '房贷', '物业'], category: '房租' },
      { keywords: ['水费', '电费', '燃气', '水电', '宽带'], category: '水电煤' },
      { keywords: ['地铁', '公交', '打车', '滴滴', '加油', '停车', '交通'], category: '交通' },
      { keywords: ['电影', '游戏', '娱乐', '健身'], category: '娱乐' },
      { keywords: ['淘宝', '京东', '购物', '衣服', '日用品'], category: '购物' },
      { keywords: ['旅游', '酒店', '旅行'], category: '旅行' },
      { keywords: ['基金', '理财', '股票', '保险'], category: '理财' },
      { keywords: ['还款', '贷款', '还债'], category: '还债' },
      { keywords: ['红包', '礼金', '人情', '份子钱'], category: '人情往来' }
    ],
    merchantRules: [
      { keywords: ['美团', '饿了么', '肯德基', '麦当劳', '星巴克'], category: '餐饮' },
      { keywords: ['滴滴', '高德打车'], category: '交通' },
      { keywords: ['淘宝', '天猫', '京东', '拼多多'], category: '购物' }
    ]
  }
};
