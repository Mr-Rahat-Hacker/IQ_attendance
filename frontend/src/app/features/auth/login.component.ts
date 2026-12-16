import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-login',
  template: `
    <div class="login-page">
      <div class="login-card">
        <div class="login-logo">
          <div class="login-brand-icon">A</div>
          <h1>AttendanceIQ</h1>
          <p>Workforce, Leave &amp; Biometric Attendance Portal</p>
        </div>

        <div *ngIf="error" class="alert alert-error">{{error}}</div>

        <div class="form-group">
          <label>Username</label>
          <input class="form-control" [(ngModel)]="username" placeholder="Enter your username" (keyup.enter)="login()">
        </div>
        <div class="form-group">
          <label>Password</label>
          <input class="form-control" type="password" [(ngModel)]="password" placeholder="Enter your password" (keyup.enter)="login()">
        </div>

        <button class="btn btn-primary" style="width:100%;padding:11px;font-size:14px" (click)="login()" [disabled]="loading">
          {{loading ? 'Signing in...' : 'Sign In'}}
        </button>

        <div style="margin-top:20px;padding-top:16px;border-top:1px solid #e2e8f0">
          <div style="font-size:12px;color:#64748b;margin-bottom:8px;text-align:center">Quick Demo Sign-In</div>
          <div class="btn-group" style="justify-content:center">
            <button class="btn btn-outline btn-sm" (click)="fillDemo('admin', 'pass123')">HR Admin</button>
            <button class="btn btn-outline btn-sm" (click)="fillDemo('teacher1', 'pass123')">Manager / Teacher</button>
            <button class="btn btn-outline btn-sm" (click)="fillDemo('student1', 'pass123')">Employee / Student</button>
          </div>
        </div>
      </div>
    </div>
  `
})
export class LoginComponent {
  username = ''; password = ''; error = ''; loading = false;
  constructor(private api: ApiService, private auth: AuthService, private router: Router) {}

  fillDemo(u: string, p: string) {
    this.username = u;
    this.password = p;
    this.login();
  }

  login() {
    if (!this.username || !this.password) { this.error = 'Please enter username and password'; return; }
    this.loading = true; this.error = '';
    this.api.login({ username: this.username, password: this.password }).subscribe({
      next: (r: any) => {
        this.auth.login(r.token, {
          username: r.username,
          role: r.role,
          userId: r.userId,
          fullName: r.fullName,
          employeeId: r.employeeId,
          department: r.department,
          shiftId: r.shiftId,
          shiftName: r.shiftName
        });
        this.router.navigate(['/dashboard']);
      },
      error: () => { this.error = 'Invalid username or password'; this.loading = false; }
    });
  }
}
