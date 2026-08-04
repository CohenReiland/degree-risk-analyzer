import { Component } from '@angular/core';

import { RiskHeader } from './components/risk-header/risk-header';

@Component({
  selector: 'app-root',
  imports: [RiskHeader],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
