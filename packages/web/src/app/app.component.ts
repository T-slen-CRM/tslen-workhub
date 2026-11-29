import {
  Component,
  HostBinding,
  OnInit,
  ChangeDetectionStrategy,
  inject,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { ThemePreferenceService } from './services/theme-preference.service';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AppComponent implements OnInit {
  @HostBinding('class') className = '';
  // Injected here so the saved light/dark/system choice applies on first paint.
  private readonly themePreference = inject(ThemePreferenceService);
  constructor(private router: Router) {}

  ngOnInit() {
    this.router.events.subscribe((evt) => {
      if (!(evt instanceof NavigationEnd)) {
        return;
      }
      window.scrollTo(0, 0);
    });
  }
}
