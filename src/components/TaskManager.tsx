import React, { useEffect, useRef, useState } from "react";
import { MAX_TASK_TEXT_LENGTH, MAX_TASKS, STORAGE_KEYS } from "../constants";
import type { Task } from "../types";
import { Language } from "../types";
import { createId } from "../utils/createId";
import { useTranslation } from "../utils/i18n";
import { useSnackbar } from "./snackbar";
import { Button, Icon, Input, Panel } from "./ui";

interface TaskManagerProps {
    language: Language;
}

const parseStoredTasks = (saved: string | null): Task[] => {
    if (!saved) return [];
    try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
            return parsed.filter(
                (task): task is Task =>
                    typeof task === "object" &&
                    task !== null &&
                    typeof task.id === "string" &&
                    typeof task.text === "string" &&
                    typeof task.completed === "boolean" &&
                    typeof task.createdAt === "number",
            );
        }
    } catch (e) {
        console.error("Failed to load tasks", e);
    }
    return [];
};

const readStoredTasks = (): Task[] => {
    try {
        return parseStoredTasks(localStorage.getItem(STORAGE_KEYS.TASKS));
    } catch (e) {
        console.error("Failed to read tasks", e);
        return [];
    }
};

const writeStoredTasks = (tasks: Task[]): boolean => {
    try {
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
        return true;
    } catch (error) {
        console.error("Failed to persist tasks", error);
        return false;
    }
};

const TaskManager: React.FC<TaskManagerProps> = ({ language }) => {
    const t = useTranslation(language);
    const snackbar = useSnackbar();

    const [tasks, setTasks] = useState<Task[]>(readStoredTasks);
    const [inputValue, setInputValue] = useState("");
    const skipPersistTasksRef = useRef<Task[] | null>(tasks);

    useEffect(() => {
        if (skipPersistTasksRef.current === tasks) {
            return;
        }
        skipPersistTasksRef.current = tasks;
        if (!writeStoredTasks(tasks)) {
            snackbar.show({
                id: "tasks-persist-failed",
                messageKey: "TASKS_PERSIST_FAILED",
                tone: "warning",
            });
        }
    }, [tasks, snackbar]);

    useEffect(() => {
        const handleStorage = (e: StorageEvent) => {
            if (
                (e.storageArea !== null &&
                    e.storageArea !== window.localStorage) ||
                (e.key !== null && e.key !== STORAGE_KEYS.TASKS)
            ) {
                return;
            }
            const nextTasks = readStoredTasks();
            skipPersistTasksRef.current = nextTasks;
            setTasks(nextTasks);
        };
        window.addEventListener("storage", handleStorage);
        return () => window.removeEventListener("storage", handleStorage);
    }, []);

    const addTask = () => {
        const trimmed = inputValue.trim().slice(0, MAX_TASK_TEXT_LENGTH);
        if (!trimmed || tasks.length >= MAX_TASKS) return;
        setTasks((prev) => {
            if (prev.length >= MAX_TASKS) return prev;
            return [
                ...prev,
                {
                    id: createId(),
                    text: trimmed,
                    completed: false,
                    createdAt: Date.now(),
                },
            ];
        });
        setInputValue("");
    };

    const toggleTask = (id: string) => {
        setTasks((prev) =>
            prev.map((task) =>
                task.id === id ? { ...task, completed: !task.completed } : task,
            ),
        );
    };

    const deleteTask = (id: string) => {
        setTasks((prev) => prev.filter((task) => task.id !== id));
    };

    const clearCompleted = () => {
        setTasks((prev) => prev.filter((task) => !task.completed));
    };

    const isFull = tasks.length >= MAX_TASKS;

    return (
        <Panel className="h-full min-h-[16rem] p-6" title={t("TASK_MODULE")}>
            <div className="flex flex-col h-full w-full relative">
                <div className="absolute -top-2 right-0 text-ui-micro font-ui-mono tracking-ui-widest text-theme-dim">
                    {t("CAPACITY")}:{" "}
                    <span
                        className={`${isFull ? "text-red-500" : "text-theme-primary"}`}
                    >
                        {tasks.length}
                    </span>
                    /{MAX_TASKS}
                </div>

                <div className="flex items-stretch gap-2 mb-4 mt-4 w-full shrink-0">
                    <div className="flex-1 min-w-0">
                        <Input
                            value={inputValue}
                            maxLength={MAX_TASK_TEXT_LENGTH}
                            onChange={(e) => setInputValue(e.target.value)}
                            placeholder={
                                isFull
                                    ? t("CAPACITY_REACHED")
                                    : t("ADD_TASK_PLACEHOLDER")
                            }
                            onKeyDown={(e) => {
                                if (
                                    e.key === "Enter" &&
                                    !e.nativeEvent.isComposing
                                ) {
                                    addTask();
                                }
                            }}
                            className="w-full"
                            disabled={isFull}
                        />
                    </div>
                    <Button
                        onClick={addTask}
                        disabled={isFull || !inputValue.trim()}
                        className="min-w-[var(--size-button-min)] h-form-control px-0 flex-shrink-0"
                    >
                        {t("ADD_TASK")}
                    </Button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto pr-2 custom-scrollbar relative">
                    {tasks.length === 0 ? (
                        <div className="flex h-full min-h-[10rem]">
                            <div className="flex-1 min-h-full flex flex-col items-center justify-center text-theme-dim/50 border-2 border-dashed border-theme-highlight/30 rounded box-border">
                                <div className="mb-2 opacity-50">
                                    <Icon
                                        name="ri-flashlight-line"
                                        className="icon-ui-display"
                                    />
                                </div>
                                <span className="font-ui-mono text-ui-xs tracking-ui-widest uppercase">
                                    {t("NO_TASKS")}
                                </span>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {tasks.map((task) => (
                                <div
                                    key={task.id}
                                    className={`group flex items-center justify-between p-3 border border-theme-highlight/50 bg-black/20 hover:bg-theme-highlight/20 transition-[background-color,opacity,border-color] duration-200 ${task.completed ? "opacity-50" : ""}`}
                                >
                                    <div className="flex items-center gap-3 overflow-hidden flex-1 min-w-0">
                                        <button
                                            onClick={() => toggleTask(task.id)}
                                            className="min-w-[24px] min-h-[24px] -m-1 inline-flex items-center justify-center flex-shrink-0 cursor-pointer"
                                            title={t("TOGGLE_TASK")}
                                            aria-label={t("TOGGLE_TASK")}
                                        >
                                            <span
                                                className={`w-4 h-4 border flex items-center justify-center transition-colors ${task.completed ? "bg-theme-primary border-theme-primary text-black" : "border-theme-dim hover:border-theme-primary"}`}
                                            >
                                                {task.completed && (
                                                    <Icon
                                                        name="ri-check-line"
                                                        className="icon-ui-xs font-bold"
                                                    />
                                                )}
                                            </span>
                                        </button>
                                        <span
                                            title={task.text}
                                            className={`font-ui-mono text-ui-sm truncate transition-colors duration-150 ${task.completed ? "line-through text-theme-dim" : "text-theme-text"}`}
                                        >
                                            {task.text}
                                        </span>
                                    </div>
                                    <button
                                        onClick={() => deleteTask(task.id)}
                                        className="opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 text-theme-dim hover:text-red-500 transition-[opacity,color] duration-150 min-w-[24px] min-h-[24px] inline-flex items-center justify-center flex-shrink-0"
                                        title={t("DELETE_TASK")}
                                        aria-label={t("DELETE_TASK")}
                                    >
                                        <Icon
                                            name="ri-close-line"
                                            className="icon-ui-lg"
                                        />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {tasks.some((task) => task.completed) && (
                    <div className="mt-4 pt-2 border-t border-theme-highlight flex justify-end shrink-0">
                        <button
                            onClick={clearCompleted}
                            className="text-ui-micro font-ui-mono uppercase tracking-ui-widest text-theme-dim hover:text-theme-primary transition-colors flex items-center gap-1 min-h-[24px]"
                            title={t("CLEAR_COMPLETED")}
                            aria-label={t("CLEAR_COMPLETED")}
                        >
                            [{t("CLEAR_COMPLETED")}]
                        </button>
                    </div>
                )}
            </div>
        </Panel>
    );
};

export default TaskManager;
