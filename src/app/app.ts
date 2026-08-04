import { Component } from '@angular/core';

import { RiskHeader } from './components/risk-header/risk-header';
import { KeystoneList } from './components/keystone-list/keystone-list';
import { PresetStudents } from './components/preset-students/preset-students';
import { OfferingEditor } from './components/offering-editor/offering-editor';
import { CoursePicker } from './components/course-picker/course-picker';

@Component({
  selector: 'app-root',
  imports: [RiskHeader, KeystoneList, PresetStudents, OfferingEditor, CoursePicker],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
