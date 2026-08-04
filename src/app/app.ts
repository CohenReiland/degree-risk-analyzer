import { Component } from '@angular/core';

import { RiskHeader } from './components/risk-header/risk-header';
import { KeystoneList } from './components/keystone-list/keystone-list';

@Component({
  selector: 'app-root',
  imports: [RiskHeader, KeystoneList],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
