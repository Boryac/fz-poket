package api

import (
	"errors"
	"net/http"

	"fzd/internal/store"
)

func shopItemByID(id string) (ShopItem, bool) {
	loadContent()
	for _, item := range shop.Items {
		if item.ID == id {
			return item, true
		}
	}
	return ShopItem{}, false
}

func (h *Handler) shopIndex(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	inventory, err := h.store.GetInventory(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "shop_failed", err.Error())
		return
	}
	dust, err := h.store.TotalDust(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "shop_failed", err.Error())
		return
	}
	loadContent()
	writeJSON(w, http.StatusOK, map[string]any{
		"configVersion": shop.ConfigVersion,
		"items":         shop.Items,
		"inventory":     inventory,
		"dust":          dust,
	})
}

func (h *Handler) purchaseShopItem(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		ItemID string `json:"itemId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	item, ok := shopItemByID(body.ItemID)
	if !ok {
		writeError(w, http.StatusBadRequest, "unknown_item", "商品不存在")
		return
	}
	if item.OneTime {
		if existing, err := h.store.GetInventory(r.Context(), p.ID); err == nil && existing[item.ID] > 0 {
			writeError(w, http.StatusConflict, "already_owned", "已解锁该商品，无需重复兑换")
			return
		}
	}
	inventory, err := h.store.PurchaseItem(r.Context(), p.ID, item.ID, item.Price)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrNotEnoughDust):
			writeError(w, http.StatusConflict, "not_enough_dust", "坊巷尘不足")
		default:
			writeError(w, http.StatusInternalServerError, "purchase_failed", err.Error())
		}
		return
	}
	dust, err := h.store.TotalDust(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "shop_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"itemId":    item.ID,
		"qty":       inventory[item.ID],
		"inventory": inventory,
		"dust":      dust,
	})
}
