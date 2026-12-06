package api

import (
	"embed"
	"encoding/json"
	"sync"

	"fzd/internal/store"
)

//go:embed content/cards.json content/pois.json content/volumes.json content/sets.json content/odds.json content/shop.json
var contentFS embed.FS

type CardDef struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Rarity    string   `json:"rarity"`
	PoiID     string   `json:"poiId"`
	VolumeID  string   `json:"volumeId"`
	ArtURL    string   `json:"artUrl"`
	Desc      string   `json:"desc"`
	Story     string   `json:"story,omitempty"`
	Culture   string   `json:"culture,omitempty"`
	Knowledge []string `json:"knowledge,omitempty"`
	Unlocked  bool     `json:"unlocked"`
}

type PoiDef struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Level      string  `json:"level"`
	Lat        float64 `json:"lat"`
	Lng        float64 `json:"lng"`
	RadiusM    float64 `json:"radiusM"`
	StaySec    int     `json:"staySec"`
	DailyLimit int     `json:"dailyLimit"`
	PackType   string  `json:"packType"`
	Theme      string  `json:"theme"`
	NeedsScan  bool    `json:"needsScan"`
	VolumeID   string  `json:"volumeId"`
	Address    string  `json:"address"`
	ImageUrl   string  `json:"imageUrl,omitempty"`
}

type VolumeDef struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	CardCount int    `json:"cardCount"`
	Reward    string `json:"reward"`
}

type SetDef struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	CardIDs []string `json:"cardIds"`
	Reward  string   `json:"reward"`
}

type OddsFile struct {
	ConfigVersion    string                `json:"configVersion"`
	CurrentPool      bool                  `json:"currentPool"`
	CurrentCardCount int                   `json:"currentCardCount"`
	PRDCardCount     int                   `json:"prdCardCount"`
	Packs            map[string]OddsPack   `json:"packs"`
	Economy          OddsEconomy           `json:"economy"`
	Limits           map[string]OddsLimits `json:"limits"`
}

type OddsPack struct {
	Name            string             `json:"name"`
	CountMin        int                `json:"countMin"`
	CountMax        int                `json:"countMax"`
	Weights         map[string]float64 `json:"weights"`
	GuaranteedRPlus bool               `json:"guaranteedRPlus"`
	Pity10Ssr       bool               `json:"pity10Ssr"`
	Note            string             `json:"note"`
}

type OddsEconomy struct {
	DustPerDuplicate      map[string]int `json:"dustPerDuplicate"`
	FragmentsPerDuplicate map[string]int `json:"fragmentsPerDuplicate"`
	FragmentDustRate      int            `json:"fragmentDustRate"`
	DailyDecomposeLimit   int            `json:"dailyDecomposeLimit"`
	ExchangeCost          int            `json:"exchangeCost"`
	SSrDuplicateGoesToSet bool           `json:"ssrDuplicateGoesToSet"`
}

type OddsLimits struct {
	FenceM       map[string]int `json:"fenceM"`
	StaySec      map[string]int `json:"staySec"`
	StayRangeSec struct {
		MinSec int `json:"minSec"`
		MaxSec int `json:"maxSec"`
	} `json:"stayRangeSec"`
	DailyPack    map[string]int `json:"dailyPack"`
	SiteDailyCap int            `json:"siteDailyCap"`
	SpeedKmh     float64        `json:"speedKmh"`
	AccuracyMaxM float64        `json:"accuracyMaxM"`
}

type ShopFile struct {
	ConfigVersion string     `json:"configVersion"`
	Items         []ShopItem `json:"items"`
}

type ShopItem struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Description string     `json:"description"`
	Price       int        `json:"price"`
	Effect      ShopEffect `json:"effect"`
	Icon        string     `json:"icon"`
}

type ShopEffect struct {
	Type         string  `json:"type"`
	Multiplier   float64 `json:"multiplier"`
	DustBonusPct int     `json:"dustBonusPct"`
}

var (
	contentOnce sync.Once
	cardsByID   map[string]CardDef
	poisByID    map[string]PoiDef
	volumes     []VolumeDef
	sets        []SetDef
	odds        OddsFile
	shop        ShopFile
)

func loadContent() {
	contentOnce.Do(func() {
		cardsByID = indexCards(loadJSON[[]CardDef]("content/cards.json"))
		poisByID = indexPois(loadJSON[[]PoiDef]("content/pois.json"))
		volumes = loadJSON[[]VolumeDef]("content/volumes.json")
		sets = loadJSON[[]SetDef]("content/sets.json")
		odds = loadJSON[OddsFile]("content/odds.json")
		shop = loadJSON[ShopFile]("content/shop.json")
		store.DustValueFn = func(cardDefID string) int {
			def, ok := cardsByID[cardDefID]
			if !ok {
				return 0
			}
			return odds.Economy.DustPerDuplicate[def.Rarity]
		}
		store.FragmentValueFn = func(cardDefID string) int {
			def, ok := cardsByID[cardDefID]
			if !ok {
				return 0
			}
			return odds.Economy.FragmentsPerDuplicate[def.Rarity]
		}
		if odds.Economy.DailyDecomposeLimit > 0 {
			store.DailyDecomposeLimit = odds.Economy.DailyDecomposeLimit
		}
		if odds.Economy.FragmentDustRate > 0 {
			store.FragmentDustRate = odds.Economy.FragmentDustRate
		}
		buildPackCardPools()
	})
}

func indexCards(items []CardDef) map[string]CardDef {
	m := make(map[string]CardDef, len(items))
	for _, c := range items {
		m[c.ID] = c
	}
	return m
}

func indexPois(items []PoiDef) map[string]PoiDef {
	m := make(map[string]PoiDef, len(items))
	for _, p := range items {
		m[p.ID] = p
	}
	return m
}

// loadJSON decodes an embedded JSON file.
func loadJSON[T any](name string) T {
	var v T
	raw, err := contentFS.ReadFile(name)
	if err != nil {
		return v
	}
	_ = json.Unmarshal(raw, &v)
	return v
}
