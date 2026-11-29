import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import {ManageUserUpdateComponent} from "./manage-users/manage-user-update/manage-user-update.component";
import {PendingComponent} from "./pending/pending.component";
import {InventoryComponent} from './inventory/inventory.component';
import {InventoryCreateComponent} from './inventory/inventory-create/inventory-create.component';
import {InventoryUpdateComponent} from './inventory/inventory-update/inventory-update.component';
import {RoleGuard} from '../guards/role.guard';
import { PAGE_HEADER_ROUTE_DATA } from '../shell/page-header/page-header-route';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    children: [
        // {
        //   path: 'manage-users', component: ManageUsersComponent, data: { animation: 'ManageUsersComponent'}
        // },
        {
          path: 'manage-user-update/:id', component: ManageUserUpdateComponent, data: { animation: 'ManageUserUpdateComponent', ...PAGE_HEADER_ROUTE_DATA }
        },
        {
          path: 'pending', component: PendingComponent, data: { animation: 'PendingComponent', ...PAGE_HEADER_ROUTE_DATA }
        },
        {
            path: 'company-rules',
            loadComponent: () => import('./company-rules/company-rules.component').then(module => module.CompanyRulesComponent),
            data: PAGE_HEADER_ROUTE_DATA,
        },
        {
            path: 'inventory',
            component: InventoryComponent,
            data: { animation: 'InventoryComponent', ...PAGE_HEADER_ROUTE_DATA }
        },
        {
            path: 'inventory-create',
            component: InventoryCreateComponent,
            data: { animation: 'InventoryCreateComponent', ...PAGE_HEADER_ROUTE_DATA }
        },
        {
            path: 'inventory-update/:id',
            component: InventoryUpdateComponent,
            data: { animation: 'InventoryUpdateComponent', ...PAGE_HEADER_ROUTE_DATA }
        },
        {
            path: 'audit-log',
            loadComponent: () => import('./audit-log/audit-log.component').then(module => module.AuditLogComponent),
            canActivate: [RoleGuard],
            data: { roles: ['admin'], ...PAGE_HEADER_ROUTE_DATA },
        }
      ],
  }
];

@NgModule({
  imports: [RouterModule.forChild(ADMIN_ROUTES)],
  exports: [RouterModule]
})
export class AdminRoutingModule { }
