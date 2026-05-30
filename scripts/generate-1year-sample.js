/**
 * 生成一年家庭消费测试数据 CSV
 * 运行: node scripts/generate-1year-sample.js
 */
const fs = require("fs");
const path = require("path");

const PAYMENTS = ["微信支付", "支付宝", "银行卡", "现金"];

const TEMPLATES = [
  { cat: "住房", parent: "生活必须品", items: ["房租", "物业费", "燃气费", "水费", "电费", "宽带年费分摊"], amounts: [3200, 3800, 3500, 3500], fixed: true },
  { cat: "饮食", parent: "生活必须品", items: ["早餐", "午餐", "晚餐外卖", "盒马采购", "周末超市", "水果", "咖啡奶茶", "家庭聚餐"], amounts: [15, 85, 280] },
  { cat: "交通", parent: "生活必须品", items: ["地铁通勤", "滴滴打车", "加油", "停车费", "高铁票"], amounts: [8, 55, 350] },
  { cat: "购物", parent: "日常消费", items: ["京东日用品", "淘宝衣服", "拼多多家居", "超市洗护", "化妆品"], amounts: [80, 450] },
  { cat: "旅游", parent: "生活品质提升", items: ["酒店住宿", "景点门票", "民宿", "旅行餐饮"], amounts: [500, 2800], sparse: true },
  { cat: "健身", parent: "生活品质提升", items: ["健身房月卡", "瑜伽课", "游泳次卡", "运动装备"], amounts: [128, 299], sparse: true },
  { cat: "学习", parent: "人生投资", items: ["在线课程", "培训费", "考试报名", "网课会员"], amounts: [199, 899], sparse: true },
  { cat: "书籍", parent: "人生投资", items: ["当当图书", "电子书", "杂志订阅"], amounts: [45, 120], sparse: true },
];

function pad(n) {
  return String(n).padStart(2, "0");
}

function dateStr(y, m, d) {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function daysInMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randBetween(min, max) {
  return Math.round((min + Math.random() * (max - min)) * 100) / 100;
}

function genYear(year) {
  const rows = [];
  const header = "日期,金额,购买物品,付款方式,分类,一级分类";

  for (let m = 1; m <= 12; m++) {
    const dim = daysInMonth(year, m);

    // 每月固定大额
    rows.push([dateStr(year, m, 1), 3200 + (m % 3) * 100, `${m}月房租`, "银行卡", "住房", "生活必须品"]);
    if (m % 3 === 0) rows.push([dateStr(year, m, 5), randBetween(600, 950), "电费缴纳", "银行卡", "住房", "生活必须品"]);
    if (m % 2 === 0) rows.push([dateStr(year, m, 12), randBetween(80, 120), "燃气费", "银行卡", "住房", "生活必须品"]);

    for (let d = 1; d <= dim; d++) {
      const date = dateStr(year, m, d);
      const dow = new Date(year, m - 1, d).getDay();
      const isWeekend = dow === 0 || dow === 6;

      // 工作日交通+饮食
      if (dow >= 1 && dow <= 5) {
        if (Math.random() < 0.85) {
          rows.push([date, pick([10, 12, 14]), "地铁通勤", pick(PAYMENTS), "交通", "生活必须品"]);
        }
        if (Math.random() < 0.7) {
          rows.push([date, randBetween(18, 42), pick(["早餐", "包子豆浆", "便利店早餐"]), pick(PAYMENTS), "饮食", "生活必须品"]);
        }
        if (Math.random() < 0.75) {
          rows.push([date, randBetween(28, 72), pick(["午餐", "盖浇饭", "黄焖鸡", "麻辣烫"]), pick(PAYMENTS), "饮食", "生活必须品"]);
        }
      }

      if (isWeekend && Math.random() < 0.6) {
        rows.push([date, randBetween(120, 320), pick(["周末超市采购", "盒马大采购", "家庭聚餐"]), pick(PAYMENTS), "饮食", "生活必须品"]);
      }

      if (Math.random() < 0.25) {
        rows.push([date, randBetween(35, 180), pick(TEMPLATES.find((t) => t.cat === "购物").items), pick(PAYMENTS), "购物", "日常消费"]);
      }

      if (Math.random() < 0.12) {
        rows.push([date, randBetween(25, 55), pick(["滴滴打车", "打车出行"]), pick(PAYMENTS), "交通", "生活必须品"]);
      }

      if (Math.random() < 0.08) {
        rows.push([date, randBetween(128, 199), pick(["健身房", "游泳", "羽毛球馆"]), pick(PAYMENTS), "健身", "生活品质提升"]);
      }

      if (Math.random() < 0.05) {
        rows.push([date, randBetween(40, 98), pick(["书籍", "电子书", "当当图书"]), pick(PAYMENTS), "书籍", "人生投资"]);
      }
    }

    // 每月若干额外
    if ([4, 5, 10].includes(m)) {
      rows.push([dateStr(year, m, 15), randBetween(800, 2200), pick(["清明出行", "五一旅行", "国庆旅游", "周末度假"]), pick(PAYMENTS), "旅游", "生活品质提升"]);
    }
    if (m === 6 || m === 11) {
      rows.push([dateStr(year, m, 20), randBetween(299, 699), pick(["在线课程", "技能培训", "网课"]), "支付宝", "学习", "人生投资"]);
    }
    if (m === 1) {
      rows.push([dateStr(year, m, 8), 199, "得到App会员", "支付宝", "学习", "人生投资"]);
    }
    if (m === 12) {
      rows.push([dateStr(year, m, 28), randBetween(400, 1200), "年终家庭聚餐", "微信支付", "饮食", "生活必须品"]);
      rows.push([dateStr(year, m, 30), randBetween(200, 800), "年货采购", "支付宝", "购物", "日常消费"]);
    }
  }

  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);

  const lines = [header, ...rows.map((r) => r.join(","))];
  return lines.join("\n") + "\n";
}

const csv = genYear(2025);
const out = path.join(__dirname, "..", "sample-data-1year.csv");
fs.writeFileSync(out, csv, "utf8");
const count = csv.split("\n").length - 2;
console.log(`Written ${out} (${count} records)`);
