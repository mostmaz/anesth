
import { useState } from 'react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/card';
import { Users, Pill, UserPlus, ScrollText, Settings } from 'lucide-react';

import UserManagementTab from '../features/admin/UserManagementTab';
import DrugCatalogTab from '../features/admin/DrugCatalogTab';
import NurseAssignmentTab from '../features/admin/NurseAssignmentTab';
import AuditLogTab from '../features/admin/AuditLogTab';
import SettingsTab from '../features/admin/SettingsTab';
import { useAuthStore } from '../stores/authStore';
import { useLang } from '../i18n';

export default function AdminPanel() {
    const [activeTab, setActiveTab] = useState('users');
    const isSenior = useAuthStore((s) => s.user?.role === 'SENIOR');
    const { t } = useLang();

    return (
        <div className="container mx-auto p-6 space-y-6">
            <div className="flex flex-col gap-2">
                <h1 className="text-3xl font-bold tracking-tight text-slate-900">{t('admin.title', 'Admin Panel')}</h1>
                <p className="text-slate-500">{t('admin.subtitle', 'Manage users, medications, and staff assignments.')}</p>
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                <TabsList className="flex flex-wrap h-auto w-full justify-start gap-1 lg:w-fit">
                    <TabsTrigger value="users" className="gap-2">
                        <Users className="w-4 h-4" /> {t('admin.users', 'User Management')}
                    </TabsTrigger>
                    <TabsTrigger value="drugs" className="gap-2">
                        <Pill className="w-4 h-4" /> {t('admin.drugs', 'Drug Catalog')}
                    </TabsTrigger>
                    <TabsTrigger value="assignments" className="gap-2">
                        <UserPlus className="w-4 h-4" /> {t('admin.assignments', 'Nurse Assignments')}
                    </TabsTrigger>
                    {isSenior && (
                        <TabsTrigger value="audit" className="gap-2">
                            <ScrollText className="w-4 h-4" /> {t('admin.audit', 'Audit Log')}
                        </TabsTrigger>
                    )}
                    {isSenior && (
                        <TabsTrigger value="settings" className="gap-2">
                            <Settings className="w-4 h-4" /> {t('admin.settings', 'Settings')}
                        </TabsTrigger>
                    )}
                </TabsList>

                <TabsContent value="users" className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>{t('admin.users', 'User Management')}</CardTitle>
                            <CardDescription>{t('admin.usersDesc', 'Create and manage system access for staff.')}</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <UserManagementTab />
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="drugs" className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>{t('admin.drugs', 'Drug Catalog')}</CardTitle>
                            <CardDescription>{t('admin.drugsDesc', 'Manage common medications for rapid prescribing.')}</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <DrugCatalogTab />
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="assignments" className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>{t('admin.assignments', 'Nurse Assignments')}</CardTitle>
                            <CardDescription>{t('admin.assignmentsDesc', 'Assign nurses to patients for the current shift.')}</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <NurseAssignmentTab />
                        </CardContent>
                    </Card>
                </TabsContent>

                {isSenior && (
                    <TabsContent value="audit" className="space-y-4">
                        <Card>
                            <CardHeader>
                                <CardTitle>{t('admin.audit', 'Audit Log')}</CardTitle>
                                <CardDescription>{t('admin.auditDesc', 'Every change, chart view and sign-in, with who did it and when.')}</CardDescription>
                            </CardHeader>
                            <CardContent>
                                <AuditLogTab />
                            </CardContent>
                        </Card>
                    </TabsContent>
                )}

                {isSenior && (
                    <TabsContent value="settings" className="space-y-4">
                        <Card>
                            <CardHeader>
                                <CardTitle>{t('admin.settings', 'Settings')}</CardTitle>
                                <CardDescription>{t('admin.settingsDesc', 'Turn features on or off for the whole unit.')}</CardDescription>
                            </CardHeader>
                            <CardContent>
                                <SettingsTab />
                            </CardContent>
                        </Card>
                    </TabsContent>
                )}
            </Tabs>
        </div>
    );
}
