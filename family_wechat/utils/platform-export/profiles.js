/**
 * 各大平台消费账单导出格式配置
 * 来源：微信/支付宝个人对账单、淘宝/京东/美团/高德等常见导出列名
 */

const PLATFORMS = [
  {
    id: 'wechat',
    name: '微信支付',
    scoreHints: ['微信', 'wechat', '微信支付账单'],
    headerMust: ['交易时间'],
    headerAny: [['交易对方', '商品', '商品名称'], ['收/支', '收支类型'], ['金额(元)', '金额', '应结订单金额', '订单金额']],
    columns: {
      date: ['交易时间', '记账时间'],
      item: ['商品', '商品名称', '商品说明', '业务名称', '备注'],
      counterparty: ['交易对方', '交易对方名称'],
      amount: ['金额(元)', '金额', '应结订单金额', '订单金额', '收支金额(元)', '收支金额'],
      direction: ['收/支', '收支类型'],
      payment: ['支付方式', '收/付款方式', '付款银行'],
      status: ['当前状态', '交易状态', '交易类型']
    },
    defaultPayment: '微信支付',
    skipStatus: ['退款成功', '交易关闭', '对方已退还', '已全额退款', '还款成功'],
    expenseDirections: ['支出', '支'],
    preambleMaxLines: 30
  },
  {
    id: 'alipay',
    name: '支付宝',
    scoreHints: ['支付宝', 'alipay'],
    headerMust: ['交易时间'],
    headerAny: [['商品说明', '商品名称'], ['收/支', '收支类型'], ['金额']],
    columns: {
      date: ['交易时间', '创建时间'],
      item: ['商品说明', '商品名称', '商品'],
      counterparty: ['交易对方', '交易对方名称', '对方名称'],
      amount: ['金额', '订单金额（元）', '订单金额', '商家实收（元）', '用户实际支付金额（分）'],
      direction: ['收/支', '收支类型'],
      payment: ['收/付款方式', '支付方式', '收付款方式'],
      status: ['交易状态', '交易类型']
    },
    defaultPayment: '支付宝',
    skipStatus: ['退款成功', '交易关闭', '已关闭', '等待确认收货'],
    expenseDirections: ['支出', '支'],
    preambleMaxLines: 30
  },
  {
    id: 'taobao',
    name: '淘宝',
    scoreHints: ['淘宝', 'taobao', '天猫'],
    headerMust: [],
    headerAny: [['订单编号', '订单号'], ['宝贝标题', '商品标题', '商品名称'], ['买家实付', '实付金额', '买家应付货款']],
    columns: {
      date: ['确认收货时间', '订单创建时间', '创建时间', '成交时间', '付款时间'],
      item: ['宝贝标题', '商品标题', '商品名称', '标题'],
      counterparty: ['店铺名称', '卖家昵称', '商家名称'],
      amount: ['买家实付', '实付金额', '买家应付货款', '实付款', '订单金额'],
      direction: [],
      payment: ['支付方式', '支付渠道'],
      status: ['订单状态', '交易状态']
    },
    defaultPayment: '支付宝',
    skipStatus: ['交易关闭', '已关闭', '取消'],
    expenseDirections: [],
    preambleMaxLines: 5
  },
  {
    id: 'jd',
    name: '京东',
    scoreHints: ['京东', 'jd.com', 'JD'],
    headerMust: [],
    headerAny: [['订单号', '订单编号'], ['商品名称', '商品信息'], ['订单金额', '实付金额', '应付金额']],
    columns: {
      date: ['下单时间', '订单完成时间', '完成时间', '支付时间', '订单时间'],
      item: ['商品名称', '商品信息', '商品标题'],
      counterparty: ['商家名称', '店铺名称', '卖家'],
      amount: ['实付金额', '订单金额', '应付金额', '支付金额'],
      direction: [],
      payment: ['支付方式', '支付渠道'],
      status: ['订单状态', '状态']
    },
    defaultPayment: '微信支付',
    skipStatus: ['已取消', '取消', '交易关闭'],
    expenseDirections: [],
    preambleMaxLines: 5
  },
  {
    id: 'meituan',
    name: '美团',
    scoreHints: ['美团', 'meituan'],
    headerMust: [],
    headerAny: [['订单编号', '订单号'], ['下单时间', '订单时间'], ['实付', '实付金额', '订单金额']],
    columns: {
      date: ['下单时间', '订单时间', '支付时间', '完成时间'],
      item: ['商品名称', '商品信息', '订单标题'],
      counterparty: ['商家名称', '店铺名称', '门店名称'],
      amount: ['实付', '实付金额', '订单金额', '用户实际支付金额（分）', '支付金额'],
      direction: ['收/支'],
      payment: ['支付方式', '支付渠道'],
      status: ['订单状态', '状态', '交易类型']
    },
    defaultPayment: '微信支付',
    skipStatus: ['已取消', '取消', '退款成功'],
    expenseDirections: ['支出', '支'],
    amountInCents: ['用户实际支付金额（分）'],
    preambleMaxLines: 5
  },
  {
    id: 'amap',
    name: '高德',
    scoreHints: ['高德', 'amap', '打车'],
    headerMust: [],
    headerAny: [['行程时间', '上车时间', '交易时间'], ['金额', '实付金额', '订单金额'], ['起点', '出发地']],
    columns: {
      date: ['行程时间', '上车时间', '交易时间', '支付时间', '完成时间'],
      item: ['服务类型', '行程类型', '商品名称', '备注'],
      counterparty: ['服务商', '司机', '车型'],
      amount: ['金额', '实付金额', '订单金额', '支付金额', '费用'],
      direction: [],
      payment: ['支付方式', '支付渠道'],
      status: ['订单状态', '状态']
    },
    defaultPayment: '支付宝',
    skipStatus: ['已取消', '取消'],
    expenseDirections: [],
    buildItemFrom: ['起点', '出发地', '起点名称'],
    buildItemTo: ['终点', '目的地', '终点名称'],
    preambleMaxLines: 5
  }
];

module.exports = { PLATFORMS };
