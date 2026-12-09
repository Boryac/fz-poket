package engineclient

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

type PityState struct {
	RCount   int `json:"r_count"`
	SRCount  int `json:"sr_count"`
	SSRCount int `json:"ssr_count"`
	URCount  int `json:"ur_count"`
}

type GachaRequest struct {
	SeedHex     string     `json:"seed_hex"`
	PackType    string     `json:"pack_type"`
	URUnlocked  bool       `json:"ur_unlocked"`
	LuckBoost   bool       `json:"luck_boost"`
	SRPlusBonus float64    `json:"sr_plus_bonus,omitempty"`
	Pity        *PityState `json:"pity,omitempty"`
	SsrStreak   int        `json:"ssr_streak"`
}

// CheckinRequest validates location samples against a POI.
type CheckinRequest struct {
	PoiID        string          `json:"poiId"`
	Level        string          `json:"level"`
	FenceRadiusM float64         `json:"radiusM"`
	StaySec      int             `json:"staySec"`
	FenceCenter  *FenceCenter    `json:"fenceCenter"`
	Samples      []CheckinSample `json:"samples"`
}

// FenceCenter is the POI center in GCJ-02 (edge-facing camelCase).
type FenceCenter struct {
	Lat float64 `json:"lat"`
	Lng float64 `json:"lng"`
}

type CheckinSample struct {
	Lat       float64 `json:"lat"`
	Lng       float64 `json:"lng"`
	AccuracyM float64 `json:"accuracyM"`
	SpeedKmh  float64 `json:"speedKmh"`
	Tms       int64   `json:"tMs"`
}

// CheckinResponse is the engine's validation verdict.
type CheckinResponse struct {
	Valid          bool   `json:"valid"`
	Reason         string `json:"reason"`
	AccumulatedSec int    `json:"accumulated_sec"`
}

type GachaResponse struct {
	PackType      string    `json:"pack_type"`
	Seed          string    `json:"seed"`
	Cards         []string  `json:"cards"`
	SsrStreak     int       `json:"ssr_streak"`
	PityAfter     PityState `json:"pity_after"`
	TriggeredPity *string   `json:"triggered_pity"`
}

type DivinationRequest struct {
	SeedHex string `json:"seed_hex"`
}

type DivinationResponse struct {
	Result string  `json:"result"`
	Roll   float64 `json:"roll"`
	Seed   string  `json:"seed"`
}

type Client struct {
	baseURL string
	http    *http.Client
}

func New(baseURL string) *Client {
	return &Client{
		baseURL: baseURL,
		http:    &http.Client{Timeout: 3 * time.Second},
	}
}

// Health checks the engine liveness endpoint.
func (c *Client) Health() error {
	resp, err := c.http.Get(c.baseURL + "/healthz")
	if err != nil {
		return fmt.Errorf("engine health: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("engine health status %d", resp.StatusCode)
	}
	return nil
}

func (c *Client) Gacha(req GachaRequest) (*GachaResponse, error) {
	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Post(c.baseURL+"/gacha", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out GachaResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

// Divination rolls a bamboo blocks (掷圣杯) outcome via the engine RNG.
func (c *Client) Divination(req DivinationRequest) (*DivinationResponse, error) {
	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Post(c.baseURL+"/divination", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out DivinationResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

// Checkin validates check-in samples against the POI fence/stay rules.
type engineCheckinSample struct {
	Lat       float64 `json:"lat"`
	Lng       float64 `json:"lng"`
	AccuracyM float64 `json:"accuracy_m"`
	SpeedKmh  float64 `json:"speed_kmh"`
	Tms       int64   `json:"t_ms"`
}

type engineCheckinRequest struct {
	PoiID        string                `json:"poi_id"`
	Level        string                `json:"level"`
	FenceRadiusM float64               `json:"fence_radius_m"`
	StaySec      int                   `json:"stay_sec"`
	FenceCenter  *engineFenceCenter    `json:"fence_center"`
	Samples      []engineCheckinSample `json:"samples"`
}

type engineFenceCenter struct {
	Lat float64 `json:"lat"`
	Lng float64 `json:"lng"`
}

// Checkin validates check-in samples against the POI fence/stay rules.
// Edge-facing fields are camelCase (openapi); the engine speaks snake_case,
// so conversion happens here at the boundary.
func (c *Client) Checkin(req CheckinRequest) (*CheckinResponse, error) {
	fc := &engineFenceCenter{}
	if req.FenceCenter != nil {
		fc.Lat, fc.Lng = req.FenceCenter.Lat, req.FenceCenter.Lng
	}
	engineReq := engineCheckinRequest{
		PoiID:        req.PoiID,
		Level:        req.Level,
		FenceRadiusM: req.FenceRadiusM,
		StaySec:      req.StaySec,
		FenceCenter:  fc,
	}
	for _, s := range req.Samples {
		engineReq.Samples = append(engineReq.Samples, engineCheckinSample{
			Lat: s.Lat, Lng: s.Lng, AccuracyM: s.AccuracyM, SpeedKmh: s.SpeedKmh, Tms: s.Tms,
		})
	}
	body, err := json.Marshal(engineReq)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Post(c.baseURL+"/checkin/validate", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out CheckinResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

// BattleCharacter is one selectable battle character and its question-bank bias.
type BattleCharacter struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Category      string `json:"category"`
	CategoryLabel string `json:"category_label"`
}

// BattleStakeRule describes how many copies of a rarity form one stake.
type BattleStakeRule struct {
	Rarity string `json:"rarity"`
	Copies int    `json:"copies"`
	Draws  int    `json:"draws"`
}

// BattleGapTier maps a score gap range to a reward rarity.
type BattleGapTier struct {
	MinGap int    `json:"min_gap"`
	MaxGap int    `json:"max_gap"`
	Rarity string `json:"rarity"`
}

// BattleConfig is the engine-owned rule table.
type BattleConfig struct {
	ConfigVersion      string            `json:"config_version"`
	Characters         []BattleCharacter `json:"characters"`
	StakeRules         []BattleStakeRule `json:"stake_rules"`
	GapTiers           []BattleGapTier   `json:"gap_tiers"`
	QuestionSeconds    int               `json:"question_seconds"`
	QuestionsPerPlayer int               `json:"questions_per_player"`
	MaxRounds          int               `json:"max_rounds"`
	PreferredPercent   int               `json:"preferred_percent"`
	RevealMS           int               `json:"reveal_ms"`
	RoundBreakMS       int               `json:"round_break_ms"`
	MatchStartMS       int               `json:"match_start_ms"`
}

// BattleReward is the engine's settlement rule result.
type BattleReward struct {
	Rarity   string   `json:"rarity"`
	Draws    int      `json:"draws"`
	Rarities []string `json:"rarities"`
}

// BattleConfig fetches the engine-owned battle rule table.
func (c *Client) BattleConfig() (*BattleConfig, error) {
	resp, err := c.http.Get(c.baseURL + "/battle/config")
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out BattleConfig
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

// BattleStake validates a wager rarity and returns its copies/units/draws.
func (c *Client) BattleStake(rarity string) (*BattleStakeRule, error) {
	body, _ := json.Marshal(map[string]string{"rarity": rarity})
	resp, err := c.http.Post(c.baseURL+"/battle/stake", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out BattleStakeRule
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

// BattleReward resolves reward rarity/draw count from stake rarity, score gap, RNG seed and optional SR+ bonus.
func (c *Client) BattleReward(stakeRarity string, scoreGap int, seedHex string, srPlusBonus float64) (*BattleReward, error) {
	body, _ := json.Marshal(map[string]any{
		"stake_rarity":  stakeRarity,
		"score_gap":     scoreGap,
		"seed_hex":      seedHex,
		"sr_plus_bonus": srPlusBonus,
	})
	resp, err := c.http.Post(c.baseURL+"/battle/reward", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out BattleReward
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

type OddsStateResponse struct {
	Version    string                        `json:"version"`
	Overridden bool                          `json:"overridden"`
	Effective  map[string]map[string]float64 `json:"effective"`
	Defaults   map[string]map[string]float64 `json:"defaults"`
}

type OddsOverridePayload struct {
	S       map[string]float64 `json:"S,omitempty"`
	A       map[string]float64 `json:"A,omitempty"`
	B       map[string]float64 `json:"B,omitempty"`
	Version string             `json:"version,omitempty"`
}

func (c *Client) GetOdds() (*OddsStateResponse, error) {
	resp, err := c.http.Get(c.baseURL + "/internal/odds")
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out OddsStateResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (c *Client) OverrideOdds(payload OddsOverridePayload) (*OddsStateResponse, error) {
	body, _ := json.Marshal(payload)
	resp, err := c.http.Post(c.baseURL+"/internal/odds/override", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out OddsStateResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (c *Client) ResetOdds() (*OddsStateResponse, error) {
	resp, err := c.http.Post(c.baseURL+"/internal/odds/reset", "application/json", nil)
	if err != nil {
		return nil, fmt.Errorf("engine: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("engine status %d: %s", resp.StatusCode, string(raw))
	}
	var out OddsStateResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}
