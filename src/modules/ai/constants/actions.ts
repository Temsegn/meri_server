import type { GeminiTool } from '../../../core/gemini/gemini'

/**
 * Everything the assistant can do in the app. The phone checks and runs these at once (assistant_actions.dart),
 * deletions only after a yes, and can undo them, so names and arguments must match that file. Nothing here touches the vault: passwords are never sent.
 */
type Field = { type: 'string' | 'number' | 'integer' | 'boolean'; description?: string; enum?: string[] } | { type: 'array'; description?: string; items: Field }

const text = (description?: string): Field => ({ type: 'string', ...(description ? { description } : {}) })
const oneOf = (...values: string[]): Field => ({ type: 'string', enum: values })
const number = (description?: string): Field => ({ type: 'number', ...(description ? { description } : {}) })
const whole = (description?: string): Field => ({ type: 'integer', ...(description ? { description } : {}) })
const yes = (description?: string): Field => ({ type: 'boolean', ...(description ? { description } : {}) })
const list = (items: Field, description?: string): Field => ({ type: 'array', items, ...(description ? { description } : {}) })

const date = text('YYYY-MM-DD')
const time = text('24-hour HH:mm, already converted from Ethiopian time')
const weekdays = list(whole(), 'Weekdays: 0 Sunday … 6 Saturday')
const priority = oneOf('high', 'medium', 'low')
const method = oneOf('cash', 'bank', 'mobile', 'other')
const slot = oneOf('breakfast', 'lunch', 'dinner', 'snack', 'drink')
const contactCategory = oneOf('Personal', 'Family', 'Friends', 'Work', 'Business', 'Clients', 'Other')
const clothingCategory = oneOf('Shirt', 'T-shirt', 'Sweater', 'Jacket', 'Trousers', 'Jeans', 'Shoes', 'Accessories')
const memoryCategory = oneOf('about', 'work', 'food', 'health', 'habits', 'goals', 'people', 'other')
/** check: done or not. quantity: an amount with a unit. duration: a timer. */
const targetType = oneOf('check', 'quantity', 'duration')
const habitCategory = oneOf('Health', 'Fitness', 'Mind', 'Learning', 'Productivity', 'Finance', 'Social', 'Other')

const action = (name: string, description: string, properties: Record<string, Field>, required: string[] = []) => ({ name, description, properties, required })

const ACTIONS = [
  action('create_task', 'Add a task to the plan, today or later.', { title: text(), date, time, priority, category: text(), notes: text(), reminder: yes(), important: yes() }, ['title', 'date']),
  action('update_task', 'Change a task, move it, or mark it done or not done.', { taskId: text(), title: text(), date, time: text('24-hour HH:mm, or "none" to remove it'), priority, category: text(), notes: text(), reminder: yes(), important: yes(), done: yes() }, ['taskId']),
  action('delete_task', 'Delete a task.', { taskId: text() }, ['taskId']),
  action('save_daily_review', 'Save the review of a day.', { date, completed: text(), missed: text(), wentWell: text(), improve: text() }),
  action(
    'create_habit',
    'Add something the user wants to repeat on many days. For one day only, use create_task.',
    {
      name: text(),
      kind: oneOf('good', 'reduce'),
      category: habitCategory,
      days: weekdays,
      targetType,
      target: whole('How much for quantity, or the minutes for duration'),
      unit: text('Only for quantity: liters, eggs, pages, glasses, ሊትር…'),
      reminder: time,
    },
    ['name', 'targetType'],
  ),
  action('update_habit', 'Change a habit, also how it is counted.', { habitId: text(), name: text(), days: weekdays, targetType, target: whole(), unit: text(), reminder: text('24-hour HH:mm, or "none" to remove it') }, ['habitId']),
  action('log_habit', 'Check in a habit for today.', { habitId: text(), done: yes(), value: whole('Today’s new total, for quantity or duration habits') }, ['habitId']),
  action('habit_timer', 'Start (on: true) or pause (on: false) the timer of a duration habit, now.', { habitId: text(), on: yes() }, ['habitId', 'on']),
  action('delete_habit', 'Delete a habit and its history.', { habitId: text() }, ['habitId']),
  action('create_note', 'Write a new note.', { title: text(), content: text(), category: text(), pinned: yes() }, ['title', 'content']),
  action('append_to_note', 'Add text to the end of a note.', { noteId: text(), content: text() }, ['noteId', 'content']),
  action('update_note', 'Change a note. `content` replaces everything in it, and you only see the start of long notes: to add text use append_to_note.', { noteId: text(), title: text(), content: text(), category: text(), pinned: yes() }, ['noteId']),
  action('delete_note', 'Delete a note.', { noteId: text() }, ['noteId']),
  action(
    'record_transaction',
    'Record money the user spent or received, today or earlier. Not for loans.',
    { type: oneOf('expense', 'income'), amount: number(), category: text('One of the user’s own categories when one fits'), description: text(), date, method, note: text() },
    ['type', 'amount', 'category'],
  ),
  action(
    'update_transaction',
    'Correct a transaction. Send only what changes.',
    { transactionId: text(), type: oneOf('expense', 'income'), amount: number(), category: text(), description: text(), date, method, note: text() },
    ['transactionId'],
  ),
  action('delete_transaction', 'Delete a transaction.', { transactionId: text() }, ['transactionId']),
  action('show_spending', 'Show the user’s spending by category as bars under the reply. Changes nothing.', { month: text('YYYY-MM') }, ['month']),
  action('set_budget', 'Set the monthly limit for a spending category.', { category: text(), amount: number(), month: whole('1–12'), year: whole() }, ['category', 'amount']),
  action('delete_budget', 'Delete the budget of a category.', { category: text(), month: whole('1–12'), year: whole() }, ['category']),
  action(
    'add_loan',
    'Record money lent to someone or borrowed from someone. Ask who it is if the user didn’t say.',
    { direction: oneOf('lent', 'borrowed'), person: text('The person’s name, as the user said it'), amount: number(), date, dueDate: date, method, note: text() },
    ['direction', 'person', 'amount'],
  ),
  action(
    'update_loan',
    'Correct a loan. Money paid back is record_loan_payment, not this.',
    { loanId: text(), direction: oneOf('lent', 'borrowed'), person: text(), amount: number('The whole loan'), date, dueDate: text('YYYY-MM-DD, or "none" to remove it'), note: text() },
    ['loanId'],
  ),
  action('delete_loan', 'Delete a loan and its payments.', { loanId: text() }, ['loanId']),
  action('record_loan_payment', 'Record money paid back on a loan.', { loanId: text(), amount: number(), date, method }, ['loanId', 'amount']),
  action('add_food', 'Add a food to the user’s foods.', { name: text(), description: text(), calories: whole(), protein: whole(), carbs: whole(), fat: whole(), slots: list(slot) }, ['name']),
  action(
    'update_food',
    'Change one of the user’s foods.',
    { foodId: text(), name: text(), description: text(), calories: whole(), protein: whole(), carbs: whole(), fat: whole(), slots: list(slot), favorite: yes() },
    ['foodId'],
  ),
  action('delete_food', 'Delete a food from the user’s foods.', { foodId: text() }, ['foodId']),
  action('plan_meal', 'Plan one of the user’s foods for a meal.', { foodId: text(), slot, date, time }, ['foodId', 'slot', 'date']),
  action('remove_meal', 'Remove a planned meal.', { slot, date }, ['slot', 'date']),
  action('mark_meal_eaten', 'Mark one of today’s planned meals as eaten or not.', { slot, eaten: yes() }, ['slot', 'eaten']),
  action('set_water', 'Set the day’s total glasses of water (add to waterToday when the user drank more).', { glasses: whole(), date }, ['glasses']),
  action('add_contact', 'Save a contact.', { firstName: text(), lastName: text(), phone: text(), email: text(), company: text(), birthday: date, category: contactCategory, notes: text() }, ['firstName']),
  action(
    'update_contact',
    'Change a contact.',
    { contactId: text(), firstName: text(), lastName: text(), phone: text(), email: text(), company: text(), birthday: date, category: contactCategory, notes: text(), favorite: yes() },
    ['contactId'],
  ),
  action('delete_contact', 'Delete a contact.', { contactId: text() }, ['contactId']),
  action('set_alarm', 'Set an alarm that rings at the next time the clock shows `time`, or on `days` every week. For one date after tomorrow use create_task with a time: it rings too. There is no snooze.', { time, label: text(), days: weekdays }, ['time']),
  action('update_alarm', 'Change an alarm, or turn it on or off. “Turn off”, “stop” and “አጥፋ” mean on: false, not delete.', { alarmId: text(), time, label: text(), days: weekdays, on: yes() }, ['alarmId']),
  action('delete_alarm', 'Delete an alarm, only when the user says delete or remove (ሰርዝ).', { alarmId: text() }, ['alarmId']),
  action('add_clothing', 'Add a piece of clothing.', { name: text(), category: clothingCategory }, ['name', 'category']),
  action('update_clothing', 'Change a piece of clothing.', { clothingId: text(), name: text(), category: clothingCategory }, ['clothingId']),
  action('plan_outfit', 'Plan what to wear on a day, from the user’s clothes.', { date, clothingIds: list(text()), reminder: time }, ['date', 'clothingIds']),
  action('delete_clothing', 'Delete a piece of clothing.', { clothingId: text() }, ['clothingId']),
  action(
    'open_page',
    'Open a page, only when the user asks to open or see it.',
    {
      page: oneOf('home', 'habits', 'plan', 'progress', 'finance', 'budget', 'loans', 'notes', 'files', 'food', 'contacts', 'clothing', 'passwords', 'alarms', 'wellbeing', 'notifications', 'profile', 'settings', 'memory', 'subscription'),
    },
    ['page'],
  ),
  action('update_settings', 'Change how the app looks, or its language.', { theme: oneOf('light', 'dark', 'system'), language: oneOf('en', 'am'), fontSize: oneOf('small', 'medium', 'large'), density: oneOf('comfortable', 'compact') }),
  action('remember', 'Remember a lasting fact the user shared about themselves. Never passwords, PINs or card numbers.', { fact: text(), category: memoryCategory }, ['fact', 'category']),
  action('update_memory', 'Correct a remembered fact.', { memoryId: text(), fact: text(), category: memoryCategory }, ['memoryId', 'fact']),
  action('forget', 'Forget a remembered fact.', { memoryId: text() }, ['memoryId']),
]

/** What Meri says. It is a tool too, so one request always brings both the words and the actions. */
export const REPLY = 'reply'

const schema = (properties: Record<string, Field>, required: string[]) => ({ type: 'object', properties, ...(required.length ? { required } : {}) })

export const ASSISTANT_TOOLS: GeminiTool[] = [
  { name: REPLY, description: 'What you say to the user. Call it exactly once in every answer, together with any actions.', parametersJsonSchema: schema({ text: text() }, ['text']) },
  ...ACTIONS.map(({ name, description, properties, required }) => ({ name, description, parametersJsonSchema: schema(properties, required) })),
]

/** The arguments each action may have; the rest is dropped. */
export const ACTION_ARGUMENTS = new Map(ACTIONS.map(({ name, properties }) => [name, new Set(Object.keys(properties))]))
