import { Component } from '@angular/core';

import { RiskHeader } from './components/risk-header/risk-header';
import { KeystoneList } from './components/keystone-list/keystone-list';
import { PresetStudents } from './components/preset-students/preset-students';

@Component({
  selector: 'app-root',
  imports: [RiskHeader, KeystoneList, PresetStudents],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
