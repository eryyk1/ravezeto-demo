import { Link } from 'react-router-dom';
import { campaignNav, primaryNav } from '../../content/navigation';

type ClientMobileMenuProps = {
  id: string;
  onLinkClick: () => void;
};

export default function ClientMobileMenu({ id, onLinkClick }: ClientMobileMenuProps) {
  return (
    <div className="mmenu" id={id} aria-hidden="true">
      <nav aria-label="Mobil menü">
        <Link to="/" onClick={onLinkClick}>
          Főoldal
        </Link>
        {primaryNav.map((item) => (
          <Link key={item.path} to={item.path} onClick={onLinkClick}>
            {item.label}
          </Link>
        ))}
        <a href="https://mentally.team" target="_blank" rel="noopener noreferrer" onClick={onLinkClick}>
          Mentally
        </a>
        <Link to={campaignNav.path} onClick={onLinkClick}>
          {campaignNav.label}
        </Link>
        <Link to="/kapcsolat" className="mcta" data-cta-name="Kapcsolat (mobilmenü)" onClick={onLinkClick}>
          Kapcsolat
        </Link>
      </nav>
    </div>
  );
}
