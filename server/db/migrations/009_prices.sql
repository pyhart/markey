-- Prices are set by the owner of the platform only. The restricted user may read them.
revoke insert, update, delete, truncate on platform_prices from app_rls;
