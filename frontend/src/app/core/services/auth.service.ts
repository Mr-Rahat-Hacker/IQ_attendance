import { Injectable } from '@angular/core';
import { Router } from '@angular/router';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private token: string | null = null;
  private currentUser: any = null;

  constructor(private router: Router) {}

  getToken(): string | null {
    return this.token;
  }

  getUser(): any {
    return this.currentUser;
  }

  isLoggedIn(): boolean {
    return Boolean(this.token && this.currentUser);
  }

  getRole(): string {
    return this.currentUser?.role || '';
  }

  hasRole(...roles: string[]): boolean {
    const r = this.getRole();
    return Boolean(r && roles.includes(r));
  }

  isAdmin(): boolean {
    return this.getRole() === 'ADMIN';
  }

  isManagerOrAdmin(): boolean {
    return this.hasRole('ADMIN', 'TEACHER');
  }

  roleLabel(): string {
    const r = this.getRole();
    if (r === 'ADMIN') return 'HR Admin';
    if (r === 'TEACHER') return 'Manager';
    if (r === 'STUDENT') return 'Employee';
    return r;
  }

  login(token: string, user: any) {
    this.token = token;
    this.currentUser = user;
  }

  logout() {
    this.token = null;
    this.currentUser = null;
    this.router.navigate(['/login']);
  }
}
