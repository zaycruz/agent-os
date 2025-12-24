import { Outlet, NavLink } from "react-router-dom";
import "./Layout.css";

function Layout() {
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="logo">
            <span className="logo-icon">&#9678;</span>
            <span className="logo-text">Agent OS</span>
          </div>
        </div>
        
        <nav className="sidebar-nav">
          <NavLink to="/" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`} end>
            <span className="nav-icon">&#8962;</span>
            Dashboard
          </NavLink>
          <NavLink to="/workspaces" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <span className="nav-icon">&#128193;</span>
            Workspaces
          </NavLink>
          <NavLink to="/runs" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <span className="nav-icon">&#9654;</span>
            Runs
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <span className="nav-icon">&#9881;</span>
            Settings
          </NavLink>
        </nav>
        
        <div className="sidebar-footer">
          <span className="version">v0.1.0</span>
        </div>
      </aside>
      
      <main className="main-content">
        <Outlet />
      </main>
    </div>
  );
}

export default Layout;

