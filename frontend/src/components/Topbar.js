import ministryLogo from '../assets/ministry-logo.png';
import NavIcon from './NavIcon';

const roleLabels = {
  pm_office: 'PM Office',
  ceo: 'CEO',
};

const formatRole = (role) => {
  if (!role) return '';
  if (roleLabels[role]) return roleLabels[role];

  return role
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
};

const getInitials = (name) => {
  if (!name) return '?';

  return name
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0))
    .join('')
    .substring(0, 2)
    .toUpperCase();
};

function Topbar({ handleLogout, showMenuButton = false, menuOpen = false, onToggleMenu }) {
  let user = {};

  try {
    user = JSON.parse(localStorage.getItem('user') || '{}');
  } catch (_error) {
    user = {};
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        {showMenuButton && (
          <button
            type="button"
            className="topbar-menu-btn"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="app-navigation"
            onClick={onToggleMenu}
          >
            <NavIcon name={menuOpen ? 'close' : 'menu'} size={20} />
          </button>
        )}

        <div className="topbar-logo-tile" aria-hidden="true">
          <img src={ministryLogo} alt="" />
        </div>

        <div className="topbar-title-block">
          <div className="system-title">MoA Foreign Travel Management System</div>
          <div className="system-subtitle">
            Ministry of Agriculture Foreign Travel Registration Platform
          </div>
        </div>
      </div>

      <div className="topbar-right">
        <div className="user-profile">
          <div className="user-avatar" aria-hidden="true">
            {getInitials(user?.fullName)}
          </div>

          <div className="user-details">
            <div className="user-name">{user?.fullName}</div>
            <div className="user-role">{formatRole(user?.role)}</div>
          </div>
        </div>

        <button type="button" className="logout-btn" onClick={handleLogout}>
          Logout
        </button>
      </div>
    </header>
  );
}

export default Topbar;
