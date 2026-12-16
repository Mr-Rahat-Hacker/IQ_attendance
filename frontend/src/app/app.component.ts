import { Component } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { AuthService } from './core/services/auth.service';
import { ApiService } from './core/services/api.service';

@Component({
  selector: 'app-root',
  template: `
    <div *ngIf="!isLoginPage" class="app-layout">
      <nav class="sidebar">
        <div class="sidebar-brand">
          <div class="brand-icon">A</div>
          <div>
            <h2>AttendanceIQ</h2>
            <span>Enterprise HRMS</span>
          </div>
        </div>

        <div class="sidebar-nav">
          <div class="nav-section-label">Attendance &amp; Self Service</div>
          <div class="nav-item" [class.active]="isActive('/dashboard')" (click)="go('/dashboard')">
            <span class="nav-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
            </span>
            <span>Dashboard</span>
          </div>

          <div *ngIf="auth.hasRole('ADMIN', 'TEACHER')" class="nav-item" [class.active]="isActive('/scanner')" (click)="go('/scanner')">
            <span class="nav-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 7V1h-6M1 7V1h6M1 17v6h6M23 17v6h-6"/><rect x="7" y="7" width="10" height="10" rx="1"/></svg>
            </span>
            <span>Scanner &amp; Kiosk</span>
          </div>

          <div class="nav-item" [class.active]="isActive('/attendance')" (click)="go('/attendance')">
            <span class="nav-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
            </span>
            <span>{{auth.isManagerOrAdmin() ? 'Muster & Logs' : 'My Attendance'}}</span>
          </div>

          <div class="nav-item" [class.active]="isActive('/leaves')" (click)="go('/leaves')">
            <span class="nav-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            </span>
            <span>Leaves &amp; Requests</span>
            <span class="nav-count" *ngIf="pendingApprovals > 0">{{pendingApprovals}}</span>
          </div>

          <div class="nav-section-label">Workforce &amp; Policy</div>
          <div class="nav-item" [class.active]="isActive('/shifts')" (click)="go('/shifts')">
            <span class="nav-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            </span>
            <span>{{auth.isAdmin() ? 'Shifts & Policies' : 'Shifts & Holidays'}}</span>
          </div>

          <div *ngIf="auth.hasRole('ADMIN', 'TEACHER')" class="nav-item" [class.active]="isActive('/users')" (click)="go('/users')">
            <span class="nav-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </span>
            <span>Employees</span>
          </div>

          <div *ngIf="auth.isAdmin()" class="nav-item" [class.active]="isActive('/devices')" (click)="go('/devices')">
            <span class="nav-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/></svg>
            </span>
            <span>Hardware Devices</span>
          </div>
        </div>

        <div class="sidebar-footer">
          <div *ngIf="user" class="user-info">
            <div class="user-avatar">{{initials(user.fullName || user.username)}}</div>
            <div>
              <strong>{{user.fullName || user.username}}</strong>
              <span class="user-role">{{auth.roleLabel()}} · {{user.employeeId || 'ID'}}</span>
            </div>
          </div>
          <div class="logout-btn" (click)="logout()">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            <span>Sign Out</span>
          </div>
        </div>
      </nav>
      <main class="main-content">
        <router-outlet></router-outlet>
      </main>
    </div>

    <div *ngIf="isLoginPage">
      <router-outlet></router-outlet>
    </div>
  `
})
export class AppComponent {
  isLoginPage = true;
  user: any = null;
  currentUrl = '';
  pendingApprovals = 0;

  constructor(private router: Router, public auth: AuthService, private api: ApiService) {
    this.router.events.subscribe(e => {
      if (e instanceof NavigationEnd) {
        this.currentUrl = e.url;
        this.isLoginPage = e.url === '/login' || e.url === '/';
        this.user = this.auth.getUser();
        if (!this.auth.isLoggedIn() && !this.isLoginPage) {
          this.router.navigate(['/login']);
        } else if (!this.isLoginPage && this.auth.isLoggedIn()) {
          this.api.dashboardSummary().subscribe({
            next: s => this.pendingApprovals = s.pendingApprovals || 0,
            error: err => {
              if (err?.status === 401) this.auth.logout();
            }
          });
        }
      }
    });
  }

  go(path: string) { this.router.navigate([path]); }
  isActive(path: string) { return this.currentUrl.startsWith(path); }
  logout() { this.auth.logout(); }
  initials(name: string): string {
    if (!name) return '?';
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
  }
}
