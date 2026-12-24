# Shopify wine orders → NTP tasting app

When a chapter organizer buys the season's wines from the retailer's Shopify store, Shopify Flow sends
the order to the NTP app. The app records it in the **Orders** tab of the master sheet, matches it to a
chapter by the organizer's email, and the admin sees it under **Wine orders** on the organizer page.
When that chapter creates a tasting, the wines they ordered are ticked for them.

You set this up once in the NTP app, and once in the retailer's Shopify admin. The retailer doesn't need
to do anything except give you staff access to Shopify with permission for **Flow**.

---

## Part 1 — NTP app (Apps Script editor, ntp-it Chrome profile)

1. Run **`setupMasterSheets`**. It adds the **Orders** tab and a **shopifySku** column to Wines.
2. Run **`makeShopifySecret`** and copy the secret it logs: a long random code. Treat it like a
   password, because anyone with it can add orders. To change it later, delete the `SHOPIFY_SECRET`
   Script Property, run `makeShopifySecret` again, and update the Flow body.
3. Optional check (DEV only): run **`testShopifyOrder`**. A row `#TEST` should appear in the Orders tab,
   matched to your own chapter, with `NTPA×2, NTPC×1` and "Gift bag ×1" under other items.
   Delete that row afterwards.

### Tell the app which Shopify products are which NTP wines

Do **one** of these:

- **Easiest, no change to the store:** in Shopify, open each NTP wine's product and note its **SKU**.
  On the organizer page → **Manage wines**, type each one in the **Shopify SKU** column, then **Save wines**.
- Or set each NTP product's SKU in Shopify to its NTP ID (`NTPA` … `NTPL`).
- Or put the NTP ID in the product title, for example "NTPA – 2022 Acme Chardonnay".

**The store sells the wines three ways, and each needs its SKU entered:**

| On the NTP order page | What to enter on Manage wines |
|---|---|
| Full case of 12, Eastern US / Western US | Both case SKUs in **Full-case SKUs**, separated by commas. Each case counts as one bottle of every wine. A product with "Full case" or "full tasting box" in its title also counts, even without its SKU. |
| Extra bottles added to a case (Custom Order link under "You May Also Like") | That bottle's SKU in the wine's **Shopify SKU** box |
| Custom order / partial case (ntp-…-bespoke-additions) | If it's a different product with a different SKU, add it to the same box after a comma, e.g. `ACME-CHARD-22, BESPOKE-ACME-CHARD` |

Products that aren't NTP wines, such as UPS shipping or gift bags, are listed as "other items" and otherwise ignored.
Each new season the store gets new products (ntp-2027-…), so re-enter the SKUs when you enter the new wines.

### Ask buyers for their chapter

Anyone may buy the wines for a chapter, not only the organizer. Put this on the NTP order page:

> **At checkout, write your AWS chapter name in the order notes.**

The app matches the note to a chapter name in the Chapters tab, for example "Hudson Valley chapter" → Hudson Valley.
Check that the retailer's checkout shows the **order notes** box. In Shopify, go to Settings → Checkout and
turn on "Allow customers to add a note", or the cart page's note field.

---

## Part 2 — Shopify Flow (retailer's Shopify admin)

1. In the Shopify admin, go to **Apps → Flow → Create workflow**.
2. **Select a trigger:** choose **Order created**.
3. Click **+** under the trigger → **Action** → **Send HTTP request**. Fill in:
   - **HTTP method:** `POST`
   - **URL:**
     `https://script.google.com/macros/s/AKfycbyq_cbS695hSuWyvc0aeKQurlHelf87DObsax0WQuzsZ6gCGga51wKY-ZdY2dCH1Xk/exec`
     (the DEV app; change it to the PROD /exec URL once PROD exists)
   - **Headers:** key `Content-Type`, value `application/json`
   - **Body:** paste the following, then replace `PASTE-THE-SECRET-HERE` with the secret from Part 1, step 2:

```liquid
{
  "action": "shopifyOrder",
  "secret": "PASTE-THE-SECRET-HERE",
  "order": {
    "id": {{ order.id | json }},
    "name": {{ order.name | json }},
    "email": {{ order.email | json }},
    "customer": {{ order.customer.displayName | json }},
    "createdAt": {{ order.createdAt | json }},
    "note": {{ order.note | json }},
    "discountCodes": {{ order.discountCodes | json }},
    "lineItems": [
      {% for li in order.lineItems %}
      { "sku": {{ li.sku | json }}, "title": {{ li.title | json }}, "quantity": {{ li.quantity | json }} }{% unless forloop.last %},{% endunless %}
      {% endfor %}
    ]
  }
}
```

4. Name the workflow **"NTP orders → tasting app"** and click **Turn on workflow**.

### Test it

- In Shopify, go to **Orders → Drafts → Create order**. Add one NTP wine, set the customer email to an
  organizer's email (yours works), and choose **Collect payment → Mark as paid**. That creates a real
  order and fires the workflow. Cancel or refund it afterwards if the retailer wants.
- Within a few seconds the order appears in the **Orders** tab and under **Wine orders** on the organizer page.
- In Flow, open the workflow → **Recent runs** to see each request. Google answers with a redirect (302),
  so Flow may show the run as failed or retried even when the order was saved. The app ignores duplicates
  of the same order, so retries are harmless. Always check the Orders tab rather than the Flow status.

### If nothing arrives

| What you see | Likely cause |
|---|---|
| No row, and the Apps Script **Executions** log shows "Not allowed" | The secret in the Flow body doesn't match `SHOPIFY_SECRET` |
| Flow can't save the body: "json filter" error | Replace each `{{ x \| json }}` with `"{{ x }}"` (quoted). It works unless names contain `"` |
| A row appears but **wines** is empty and everything is under other items | The SKUs aren't known: fill in **Shopify SKU** on Manage wines |
| A row appears with no chapter | Not an organizer's email and no recognisable chapter name in the order note: assign it under **Wine orders** |
| No row, no error | An order with no NTP wines from someone who isn't an organizer is ignored on purpose |

---

## How matching works (for whoever maintains this)

- Code: `src/Shopify.gs` (`shopifyOrder`, `adminListOrders`, `adminAssignOrder`, `orderedWines_`).
- **Chapter:** the order email is matched to the Organizers tab; else a chapter name in the order note
  (`chapterFromNote_`: case, punctuation and accents ignored, longest name wins, a tie = unmatched). Otherwise the order is unmatched until the
  admin picks a chapter, or marks it "Not an NTP chapter order" (stored as `IGNORE`).
- **Wines:** a SKU equal to `NTPx` or to one of `Wines.shopifySku` (comma list), or `NTPx` in the title. A full-case line
  (SKU in Script Property `SHOPIFY_CASE_SKUS`, set on Manage wines, or "Full case" / "full tasting box" in the title) adds one of every wine per case.
  Quantities are added together, across all of a chapter's orders.
- **Duplicates:** one row per Shopify order id.
- **New season:** the Orders tab starts empty in the new master sheet (it isn't carried over).
