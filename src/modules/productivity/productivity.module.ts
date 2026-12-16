import { Module, type OnModuleInit } from '@nestjs/common'
import { CollectionRegistry } from '../synchronization/handlers/collection-registry'
import { HabitsController } from './habits/habits.controller'
import { habitsCollections } from './habits/habits.collections'
import { NotesController } from './notes/notes.controller'
import { notesCollections } from './notes/notes.collections'
import { PlansController } from './plans/plans.controller'
import { plansCollections } from './plans/plans.collections'
import { TasksController } from './tasks/tasks.controller'
import { tasksCollections } from './tasks/tasks.collections'

/** Habits, tasks, daily plans and notes. */
@Module({ controllers: [HabitsController, TasksController, PlansController, NotesController] })
export class ProductivityModule implements OnModuleInit {
  constructor(private readonly registry: CollectionRegistry) {}

  onModuleInit() {
    this.registry.register(...habitsCollections, ...tasksCollections, ...plansCollections, ...notesCollections)
  }
}
