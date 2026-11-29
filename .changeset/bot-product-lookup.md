---
'@oppenheimer/api': minor
---

Bots get `product_lookup`, read-only: given an exact model, its variant's
attributes, a market (Spain first) and an optional item-price limit, it reads
the retailer pages a web search found and verifies only the offers each page's
own structured data states for that model and variant, with their price, stock
and seller. A family price, a stale, out-of-stock or unstated-stock offer is
left out with why; the item price and the delivered total are said apart.
No checkout or price tracking.
