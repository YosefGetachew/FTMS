import './App.css';
import { useCallback, useEffect, useState } from 'react';

import Login from './components/Login';
import Register from './components/Register';
import Sidebar from './components/Sidebar';
import Topbar from './components/Topbar';
import ResetPassword from './components/ResetPassword';
import RequestForm from './components/RequestForm';
import RequestTable from './components/RequestTable';
import DashboardStats from './components/DashboardStats';
import Reports from './components/Reports';
import Settings from './components/Settings';
import UserManagement from './components/UserManagement';
import Notifications from './components/Notifications';
import AuditTrail from './components/AuditTrail';
import PendingUsers from './components/PendingUsers';
import TravelStatus from './components/TravelStatus';
import ErrorBoundary from './components/ErrorBoundary';
import NavIcon from './components/NavIcon';
import { FeedbackHost } from './components/Feedback';
import './global-polish.css';
import './app-shell.css';

const pageTitles = {
  dashboard: 'Dashboard',
  'travel-request': 'New Travel Request',
  'submitted-requests': 'Submitted Requests',
  'travel-status': 'Travel Status',
  reports: 'Reports',
  'audit-trail': 'Audit Trail',
  settings: 'Organization Settings',
  'user-management': 'User Management',
  'pending-users': 'Pending Users',
  notifications: 'Notifications',
  'reset-password': 'Reset Password',
};

const getStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem('user') || '{}');
  } catch (_error) {
    return {};
  }
};

const adminRoles = ['admin', 'super_admin'];
const reportRoles = [...adminRoles, 'office_head', 'minister'];
const adminOnlyPages = ['pending-users', 'user-management', 'settings', 'audit-trail'];
const protocolRestrictedPages = ['audit-trail', 'reset-password'];

const getDefaultPage = (role) => {
  if (adminRoles.includes(role)) return 'dashboard';
  if (reportRoles.includes(role)) return 'reports';
  if (role === 'traveler') return 'submitted-requests';
  return 'dashboard';
};

// Pages a role may open from the address bar. Mirrors what the sidebar shows;
// the API still enforces the real permissions.
const canOpenPage = (page, role) => {
  if (!pageTitles[page]) return false;
  if (adminOnlyPages.includes(page)) return adminRoles.includes(role);
  if (page === 'reports') return reportRoles.includes(role);
  return true;
};

const readPageFromHash = (role) => {
  const page = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
  return canOpenPage(page, role) ? page : null;
};

function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(localStorage.getItem('token'));
  const [user] = useState(getStoredUser);

  const [activePage, setActivePage] = useState(
    () => readPageFromHash(user?.role) || getDefaultPage(user?.role)
  );
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia('(max-width: 900px)').matches
  );
  const [menuOpen, setMenuOpen] = useState(false);

  const [activeAuthPage, setActiveAuthPage] = useState('login');
  const isAdminUser = adminRoles.includes(user?.role);

  // Keep the open page in the URL so Back/Forward and refresh keep your place.
  useEffect(() => {
    if (!isLoggedIn) return;

    const target = `#${activePage}`;

    if (window.location.hash !== target) {
      if (window.location.hash) {
        window.location.hash = activePage;
      } else {
        window.history.replaceState(null, '', target);
      }
    }

    document.title = `${pageTitles[activePage] || 'Workspace'} | FTMS`;
  }, [activePage, isLoggedIn]);

  useEffect(() => {
    const syncFromHash = () => {
      const page = readPageFromHash(user?.role);
      if (page) setActivePage(page);
    };

    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, [user?.role]);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');

    const syncMobileState = () => {
      setIsMobile(query.matches);
      if (!query.matches) setMenuOpen(false);
    };

    syncMobileState();
    query.addEventListener('change', syncMobileState);

    return () => query.removeEventListener('change', syncMobileState);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('mobile-menu-locked', isMobile && menuOpen);
    return () => document.body.classList.remove('mobile-menu-locked');
  }, [isMobile, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return undefined;

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.history.replaceState(null, '', window.location.pathname);
    window.location.reload();
  };

  const openPage = useCallback((page) => {
    setActivePage(page);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  }, []);

  if (!isLoggedIn) {
    return (
      <>
        {activeAuthPage === 'register' ? (
          <Register setActiveAuthPage={setActiveAuthPage} />
        ) : (
          <Login
            setIsLoggedIn={setIsLoggedIn}
            setActiveAuthPage={setActiveAuthPage}
          />
        )}
        <FeedbackHost />
      </>
    );
  }

  const canCreateRequest = user?.role !== 'minister' && user?.role !== 'pm_office';
  const canViewReports = reportRoles.includes(user?.role);

  // Up to four direct items; everything else is under "More" (the sidebar drawer).
  const mobileNavItems = (isAdminUser
    ? [
        { id: 'dashboard', label: 'Home' },
        { id: 'submitted-requests', label: 'Requests' },
        { id: 'pending-users', label: 'Pending' },
        { id: 'reports', label: 'Reports' },
      ]
    : [
        { id: 'dashboard', label: 'Home', show: user?.role !== 'traveler' },
        { id: 'travel-request', label: 'New', show: canCreateRequest },
        { id: 'submitted-requests', label: 'Requests' },
        {
          id: canViewReports ? 'reports' : 'travel-status',
          label: canViewReports ? 'Reports' : 'Status',
        },
      ]
  ).filter((item) => item.show !== false);

  const renderPage = () => {
    if (user?.role === 'protocol' && protocolRestrictedPages.includes(activePage)) {
      return <RequestTable />;
    }

    switch (activePage) {
      case 'dashboard':
        return <DashboardStats setActivePage={openPage} />;
      case 'travel-request':
        return <RequestForm />;
      case 'submitted-requests':
        return <RequestTable />;
      case 'travel-status':
        return <TravelStatus />;
      case 'reports':
        return <Reports />;
      case 'audit-trail':
        return <AuditTrail />;
      case 'settings':
        return <Settings />;
      case 'user-management':
        return <UserManagement />;
      case 'pending-users':
        return <PendingUsers />;
      case 'notifications':
        return <Notifications />;
      case 'reset-password':
        return <ResetPassword />;
      default:
        return <DashboardStats setActivePage={openPage} />;
    }
  };

  const navigationHidden = isMobile && !menuOpen;

  return (
    <div className={`layout ${isMobile ? 'is-mobile' : ''} ${menuOpen ? 'mobile-menu-open' : ''}`}>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          // Move focus without replacing the page name in the URL.
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to main content
      </a>

      <div
        id="app-navigation"
        className="app-navigation"
        aria-hidden={navigationHidden || undefined}
        inert={navigationHidden || undefined}
      >
        <Sidebar
          activePage={activePage}
          setActivePage={openPage}
          onNavigate={() => setMenuOpen(false)}
        />
      </div>

      {isMobile && menuOpen && (
        <button
          type="button"
          className="mobile-menu-backdrop"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className={`main-content ${isMobile ? 'mobile-main-content' : ''}`}>
        <Topbar
          handleLogout={handleLogout}
          showMenuButton={isMobile}
          menuOpen={menuOpen}
          onToggleMenu={() => setMenuOpen((open) => !open)}
        />

        <main id="main-content" className="app-main" tabIndex={-1}>
          <ErrorBoundary resetKey={activePage} onRecover={() => openPage('dashboard')}>
            {renderPage()}
          </ErrorBoundary>
        </main>
      </div>

      {isMobile && (
        <nav className="mobile-bottom-nav" aria-label="Quick navigation">
          {mobileNavItems.map((item) => (
            <button
              type="button"
              key={item.id}
              className={activePage === item.id ? 'active' : ''}
              aria-current={activePage === item.id ? 'page' : undefined}
              onClick={() => openPage(item.id)}
            >
              <span className="mobile-nav-icon">
                <NavIcon name={item.id} size={20} />
              </span>
              <small>{item.label}</small>
            </button>
          ))}

          <button
            type="button"
            className={menuOpen ? 'active' : ''}
            aria-expanded={menuOpen}
            aria-controls="app-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="mobile-nav-icon">
              <NavIcon name="more" size={20} />
            </span>
            <small>More</small>
          </button>
        </nav>
      )}

      <FeedbackHost />
    </div>
  );
}

export default App;
