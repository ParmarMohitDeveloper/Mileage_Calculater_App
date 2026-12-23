import { Router } from "express";
import {
  createExpense,
  createRecurringExpense,
  deleteExpense,
  deleteRecurringExpense,
  getBudgets,
  getExpenses,
  getRecurringExpenses,
  getTodayExpenseStatus,
  logRecurringExpense,
  updateExpense,
  upsertBudget,
} from "../controllers/expensesController";

const router = Router();

router.get("/", getExpenses);
router.get("/today-status", getTodayExpenseStatus);
router.get("/budgets", getBudgets);
router.put("/budgets", upsertBudget);
router.get("/recurring", getRecurringExpenses);
router.post("/recurring", createRecurringExpense);
router.post("/recurring/:id/log", logRecurringExpense);
router.delete("/recurring/:id", deleteRecurringExpense);
router.post("/", createExpense);
router.put("/:id", updateExpense);
router.delete("/:id", deleteExpense);

export default router;
