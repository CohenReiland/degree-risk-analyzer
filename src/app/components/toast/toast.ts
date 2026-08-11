import { Component, inject } from '@angular/core';

import { PlannerStore } from '../../planner-store';

@Component({
  selector: 'app-toast',
  imports: [],
  templateUrl: './toast.html',
  styleUrl: './toast.css',
})
export class Toast {
  protected readonly store = inject(PlannerStore);
}
