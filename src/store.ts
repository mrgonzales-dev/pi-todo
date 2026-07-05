/**
 * File-based todo store — reads and writes .pi/todo.json in the project root.
 * All operations are synchronous to avoid race conditions (Node single-threaded).
 */

import * as fs from "node:fs";
import * as path from "node:path";

export type TodoStatus = "pending" | "in-progress" | "done" | "blocked";
export type TodoPriority = "low" | "medium" | "high" | "critical";

export interface TodoItem {
	id: string;
	text: string;
	status: TodoStatus;
	priority: TodoPriority;
	assignee: string | null;
	createdAt: string;
	updatedAt: string;
	blockedBy: string | null;
}

export interface TodoStore {
	items: TodoItem[];
	counter: number;
}

const DEFAULT_PRIORITY: TodoPriority = "medium";

/** Get the path to the todo file for the given project root */
export function getTodoPath(cwd: string): string {
	return path.join(cwd, ".pi", "todo.json");
}

/** Read the todo store from disk. Returns empty store if file doesn't exist. */
export function readStore(cwd: string): TodoStore {
	const todoPath = getTodoPath(cwd);
	try {
		const raw = fs.readFileSync(todoPath, "utf-8");
		const parsed = JSON.parse(raw) as TodoStore;
		if (!parsed.items || !Array.isArray(parsed.items)) {
			return { items: [], counter: 0 };
		}
		return parsed;
	} catch {
		return { items: [], counter: 0 };
	}
}

/** Write the todo store to disk. Creates .pi/ directory if needed. */
export function writeStore(cwd: string, store: TodoStore): void {
	const todoPath = getTodoPath(cwd);
	const dir = path.dirname(todoPath);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(todoPath, JSON.stringify(store, null, "\t") + "\n", "utf-8");
}

/** Generate the next task ID */
function nextId(counter: number): string {
	return `T-${String(counter).padStart(3, "0")}`;
}

/** Create a new todo item */
export function addItem(
	cwd: string,
	text: string,
	priority?: TodoPriority,
	assignee?: string,
	blockedBy?: string,
): TodoItem {
	const store = readStore(cwd);
	store.counter += 1;
	const now = new Date().toISOString();
	const item: TodoItem = {
		id: nextId(store.counter),
		text,
		status: "pending",
		priority: priority ?? DEFAULT_PRIORITY,
		assignee: assignee ?? null,
		createdAt: now,
		updatedAt: now,
		blockedBy: blockedBy ?? null,
	};
	store.items.push(item);
	writeStore(cwd, store);
	return item;
}

/** Update an existing todo item by ID. Returns the updated item or null if not found. */
export function updateItem(
	cwd: string,
	id: string,
	updates: Partial<Pick<TodoItem, "text" | "status" | "priority" | "assignee" | "blockedBy">>,
): TodoItem | null {
	const store = readStore(cwd);
	const item = store.items.find((i) => i.id === id);
	if (!item) return null;
	if (updates.text !== undefined) item.text = updates.text;
	if (updates.status !== undefined) item.status = updates.status;
	if (updates.priority !== undefined) item.priority = updates.priority;
	if (updates.assignee !== undefined) item.assignee = updates.assignee;
	if (updates.blockedBy !== undefined) item.blockedBy = updates.blockedBy;
	item.updatedAt = new Date().toISOString();
	writeStore(cwd, store);
	return item;
}

/** Toggle status: pending → in-progress → done → pending. Returns updated item or null. */
export function toggleItem(cwd: string, id: string): TodoItem | null {
	const store = readStore(cwd);
	const item = store.items.find((i) => i.id === id);
	if (!item) return null;
	const cycle: Record<TodoStatus, TodoStatus> = {
		pending: "in-progress",
		"in-progress": "done",
		done: "pending",
		blocked: "in-progress",
	};
	item.status = cycle[item.status];
	item.updatedAt = new Date().toISOString();
	writeStore(cwd, store);
	return item;
}

/** Remove an item by ID. Returns true if removed, false if not found. */
export function removeItem(cwd: string, id: string): boolean {
	const store = readStore(cwd);
	const before = store.items.length;
	store.items = store.items.filter((i) => i.id !== id);
	if (store.items.length === before) return false;
	writeStore(cwd, store);
	return true;
}

/** List items, optionally filtered by status. */
export function listItems(cwd: string, filter?: string): TodoItem[] {
	const store = readStore(cwd);
	if (!filter || filter === "all") return store.items;
	return store.items.filter((i) => i.status === filter);
}

/** Remove all completed items. Returns the count removed. */
export function clearCompleted(cwd: string): number {
	const store = readStore(cwd);
	const before = store.items.length;
	store.items = store.items.filter((i) => i.status !== "done");
	const removed = before - store.items.length;
	if (removed > 0) writeStore(cwd, store);
	return removed;
}

/** Reorder an item up (earlier) or down (later) in the list. Returns true if moved. */
export function reorderItem(cwd: string, id: string, direction: "up" | "down"): boolean {
	const store = readStore(cwd);
	const index = store.items.findIndex((i) => i.id === id);
	if (index === -1) return false;
	if (direction === "up" && index === 0) return false;
	if (direction === "down" && index === store.items.length - 1) return false;
	const swapWith = direction === "up" ? index - 1 : index + 1;
	[store.items[index], store.items[swapWith]] = [store.items[swapWith]!, store.items[index]!];
	writeStore(cwd, store);
	return true;
}

/** Shape of a single bulk operation */
export interface BulkOperationInput {
	op: "add" | "update" | "toggle" | "remove";
	id?: string;
	text?: string;
	status?: TodoStatus;
	priority?: TodoPriority;
	assignee?: string;
	blockedBy?: string;
}

/** Per-op result in the bulk response */
export interface BulkOpResult {
	op: BulkOperationInput["op"];
	id?: string;
	success: boolean;
	error?: string;
	item?: TodoItem;
}

/** Bulk result returned to the tool caller */
export interface BulkResult {
	items: TodoItem[];
	results: BulkOpResult[];
	succeeded: number;
	failed: number;
}

/**
 * Apply a batch of operations in a single read-modify-write cycle.
 * Best-effort: valid ops apply even if others fail. Per-op results returned.
 * Never aborts the batch on a single op failure.
 */
export function bulkApply(cwd: string, operations: BulkOperationInput[]): BulkResult {
	const store = readStore(cwd);
	const now = new Date().toISOString();
	const results: BulkOpResult[] = [];
	let succeeded = 0;
	let failed = 0;

	const cycle: Record<TodoStatus, TodoStatus> = {
		pending: "in-progress",
		"in-progress": "done",
		done: "pending",
		blocked: "in-progress",
	};

	for (const operation of operations) {
		try {
			switch (operation.op) {
				case "add": {
					if (!operation.text) {
						failed += 1;
						results.push({ op: "add", success: false, error: "text is required for add" });
						break;
					}
					store.counter += 1;
					const item: TodoItem = {
						id: nextId(store.counter),
						text: operation.text,
						status: "pending",
						priority: operation.priority ?? DEFAULT_PRIORITY,
						assignee: operation.assignee ?? null,
						createdAt: now,
						updatedAt: now,
						blockedBy: operation.blockedBy ?? null,
					};
					store.items.push(item);
					succeeded += 1;
					results.push({ op: "add", id: item.id, success: true, item });
					break;
				}

				case "update": {
					if (!operation.id) {
						failed += 1;
						results.push({ op: "update", success: false, error: "id is required for update" });
						break;
					}
					const item = store.items.find((i) => i.id === operation.id);
					if (!item) {
						failed += 1;
						results.push({ op: "update", id: operation.id, success: false, error: "item not found" });
						break;
					}
					if (operation.text !== undefined) item.text = operation.text;
					if (operation.status !== undefined) item.status = operation.status;
					if (operation.priority !== undefined) item.priority = operation.priority;
					if (operation.assignee !== undefined) item.assignee = operation.assignee;
					if (operation.blockedBy !== undefined) item.blockedBy = operation.blockedBy;
					item.updatedAt = now;
					succeeded += 1;
					results.push({ op: "update", id: item.id, success: true, item });
					break;
				}

				case "toggle": {
					if (!operation.id) {
						failed += 1;
						results.push({ op: "toggle", success: false, error: "id is required for toggle" });
						break;
					}
					const item = store.items.find((i) => i.id === operation.id);
					if (!item) {
						failed += 1;
						results.push({ op: "toggle", id: operation.id, success: false, error: "item not found" });
						break;
					}
					item.status = cycle[item.status];
					item.updatedAt = now;
					succeeded += 1;
					results.push({ op: "toggle", id: item.id, success: true, item });
					break;
				}

				case "remove": {
					if (!operation.id) {
						failed += 1;
						results.push({ op: "remove", success: false, error: "id is required for remove" });
						break;
					}
					const before = store.items.length;
					store.items = store.items.filter((i) => i.id !== operation.id);
					if (store.items.length === before) {
						failed += 1;
						results.push({ op: "remove", id: operation.id, success: false, error: "item not found" });
						break;
					}
					succeeded += 1;
					results.push({ op: "remove", id: operation.id, success: true });
					break;
				}

				default: {
					failed += 1;
					results.push({ op: operation.op, success: false, error: `unknown op '${operation.op}'` });
					break;
				}
			}
		} catch (error) {
			failed += 1;
			const msg = error instanceof Error ? error.message : String(error);
			results.push({ op: operation.op, id: operation.id, success: false, error: msg });
		}
	}

	writeStore(cwd, store);
	return { items: store.items, results, succeeded, failed };
}
