import { Component, OnInit, ChangeDetectionStrategy, input } from '@angular/core';

@Component({
  selector: 'app-auth-header',
  templateUrl: './auth-header.component.html',
  styleUrls: ['./auth-header.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AuthHeaderComponent implements OnInit {
  readonly signTitle = input<string>();
  readonly signRouterLink = input<string[]>();

  constructor() {}

  ngOnInit(): void {}
}
