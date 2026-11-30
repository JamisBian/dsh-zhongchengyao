# 数据说明

本目录不再保存旧版经方 JSON。

运行时数据由 `lib/data/chp-entries.js` 提供，来源为：

- 《中国药典》2020 年版一部「成方制剂和单味制剂」，国家药典委员会；
- 官方在线全文：<https://ydz.chp.org.cn/>；
- 抓取脚本：`scripts/fetch-chp.mjs`；
- 解析/校准/安全分析：`scripts/gen-chp-data.py` 与 `scripts/chp/`。

抓取缓存（约 13 MB，1607 条原始 HTML）默认写入 `.research/chp-raw/`，不提交到仓库。
