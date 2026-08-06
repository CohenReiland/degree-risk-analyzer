import { Component, signal } from '@angular/core';

import { RiskHeader } from './components/risk-header/risk-header';
import { PlanWarnings } from './components/plan-warnings/plan-warnings';
import { KeystoneList } from './components/keystone-list/keystone-list';
import { PresetStudents } from './components/preset-students/preset-students';
import { PlanSettings } from './components/plan-settings/plan-settings';
import { OfferingEditor } from './components/offering-editor/offering-editor';
import { CoursePicker } from './components/course-picker/course-picker';
import { TermPlan } from './components/term-plan/term-plan';
import { PrereqGraph } from './components/prereq-graph/prereq-graph';
import { XrayList } from './components/xray-list/xray-list';

type SecondaryTab = 'graph' | 'courses' | 'plan' | 'xray';

@Component({
  selector: 'app-root',
  imports: [
    RiskHeader,
    PlanWarnings,
    KeystoneList,
    PresetStudents,
    PlanSettings,
    OfferingEditor,
    CoursePicker,
    TermPlan,
    PrereqGraph,
    XrayList,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly activeTab = signal<SecondaryTab>('graph');

  protected setTab(tab: SecondaryTab): void {
    this.activeTab.set(tab);
  }
}
