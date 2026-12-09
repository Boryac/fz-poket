package security

type RoleDefinition struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Permissions []string `json:"permissions"`
}

var BuiltinRoles = []RoleDefinition{
	{
		ID:          "super_admin",
		Name:        "超级管理员",
		Description: "拥有全部模块、权限安全、数据库安全编辑与合服最高权限",
		Permissions: []string{"*"},
	},
	{
		ID:          "operator",
		Name:        "游戏运营",
		Description: "负责 BI 数据、玩家资产补偿、LiveOps 热更、邮件群发与区服滚服调度",
		Permissions: []string{
			"bi:read", "player:read", "player:write", "player:sanction",
			"liveops:read", "liveops:write", "mail:read", "mail:send", "mail:broadcast",
			"social:read", "social:moderate", "realm:read", "realm:write", "logs:read",
		},
	},
	{
		ID:          "support",
		Name:        "客服专员",
		Description: "负责客诉定位（玩家详情/时间轴）、小额单人补发与聊天风控处置",
		Permissions: []string{
			"bi:read", "player:read", "player:sanction",
			"mail:read", "mail:send", "social:read", "social:moderate",
			"realm:read", "logs:read",
		},
	},
	{
		ID:          "auditor",
		Name:        "只读审计",
		Description: "全模块只读查看、日志/审计导出与只读 SQL 查询",
		Permissions: []string{
			"bi:read", "player:read", "liveops:read", "mail:read",
			"social:read", "realm:read", "logs:read", "db:query",
		},
	},
}

func HasPermission(perms []string, required string) bool {
	for _, p := range perms {
		if p == "*" || p == required {
			return true
		}
	}
	return false
}
