/**
 * TypeBox parameter schema for the todo tool
 */

import { Type } from "typebox";

const StatusEnum = Type.Unsafe({
	type: "string",
	enum: ["pending", "in-progress", "done", "blocked"],
	description: "Task status: pending, in-progress, done, or blocked",
});

const PriorityEnum = Type.Unsafe({
	type: "string",
	enum: ["low", "medium", "high", "critical"],
	description: "Task priority: low, medium, high, or critical",
});

const ActionEnum = Type.Unsafe({
	type: "string",
	enum: ["add", "update", "toggle", "remove", "list", "clear", "reorder", "bulk"],
	description: "Action to perform on the todo list",
});

const FilterEnum = Type.Unsafe({
	type: "string",
	enum: ["all", "pending", "in-progress", "done", "blocked"],
	description: "Filter for list action: all, pending, in-progress, done, or blocked",
});

const DirectionEnum = Type.Unsafe({
	type: "string",
	enum: ["up", "down"],
	description: "Reorder direction: up (earlier) or down (later)",
});

const BulkOpEnum = Type.Unsafe({
	type: "string",
	enum: ["add", "update", "toggle", "remove"],
	description: "Bulk operation type: add, update, toggle, or remove",
});

const BulkOperation = Type.Object({
	op: BulkOpEnum,
	id: Type.Optional(Type.String({ description: "Task ID for update, toggle, remove ops" })),
	text: Type.Optional(Type.String({ description: "Task text for add, or new text for update" })),
	status: Type.Optional(StatusEnum),
	priority: Type.Optional(PriorityEnum),
	assignee: Type.Optional(Type.String({ description: "Who is assigned (e.g. Ultron, Marcus, Quinn)" })),
	blockedBy: Type.Optional(Type.String({ description: "Task ID this item is blocked by (null to clear)" })),
});

export const TodoParams = Type.Object({
	action: ActionEnum,
	id: Type.Optional(Type.String({ description: "Task ID (e.g. T-001). Required for update, toggle, remove, reorder." })),
	text: Type.Optional(Type.String({ description: "Task description text. Required for add, optional for update." })),
	status: Type.Optional(StatusEnum),
	priority: Type.Optional(PriorityEnum),
	assignee: Type.Optional(Type.String({ description: "Who is assigned to this task (e.g. Ultron, Marcus, Quinn)" })),
	filter: Type.Optional(FilterEnum),
	blockedBy: Type.Optional(Type.String({ description: "Task ID this item is blocked by (null to clear)" })),
	direction: Type.Optional(DirectionEnum),
	operations: Type.Optional(Type.Array(BulkOperation, { description: "Array of operations for bulk action. Each op: { op, id?, text?, status?, priority?, assignee?, blockedBy? }. All ops execute in one read-modify-write cycle, best-effort, per-op results returned." })),
});
