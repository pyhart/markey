<?php
/**
 * Plugin Name: Markey Marketing
 * Description: Connects this website with your marketing platform: visitors, chat, popups, forms and reviews.
 * Version: 1.0.0
 * Requires at least: 6.0
 * Requires PHP: 7.4
 */
if ( ! defined( 'ABSPATH' ) ) { exit; }

function markey_server() { return untrailingslashit( esc_url_raw( get_option( 'markey_server', '' ) ) ); }

add_action( 'admin_init', function () {
	register_setting( 'markey', 'markey_server', array( 'type' => 'string', 'sanitize_callback' => function ( $v ) { $p = wp_parse_url( trim( (string) $v ) ); return empty( $p['host'] ) ? '' : esc_url_raw( ( isset( $p['scheme'] ) ? $p['scheme'] : 'https' ) . '://' . $p['host'] . ( isset( $p['port'] ) ? ':' . (int) $p['port'] : '' ) ); } ) );
	register_setting( 'markey', 'markey_site', array( 'type' => 'string', 'sanitize_callback' => function ( $v ) { return preg_replace( '/[^A-Za-z0-9_-]/', '', (string) $v ); } ) );
} );

add_action( 'admin_menu', function () {
	add_options_page( 'Markey', 'Markey', 'manage_options', 'markey', function () {
		if ( ! current_user_can( 'manage_options' ) ) { return; } ?>
		<div class="wrap"><h1>Markey</h1><form method="post" action="options.php"><?php settings_fields( 'markey' ); ?>
		<table class="form-table"><tr><th><label for="markey_server">Address of your platform</label></th><td><input class="regular-text" type="url" id="markey_server" name="markey_server" placeholder="https://marketing.example.com" value="<?php echo esc_attr( get_option( 'markey_server', '' ) ); ?>"></td></tr>
		<tr><th><label for="markey_site">Site ID</label></th><td><input class="regular-text" id="markey_site" name="markey_site" value="<?php echo esc_attr( get_option( 'markey_site', '' ) ); ?>"><p class="description">The value of data-site in the code that the platform shows for your website.</p></td></tr></table>
		<?php submit_button(); ?></form>
		<p>Show a form with <code>[markey_form id="FORM_ID"]</code></p></div>
	<?php } );
} );

// Visits, chat and popups.
add_action( 'wp_footer', function () {
	$server = markey_server(); $site = get_option( 'markey_site', '' );
	if ( $server && $site && ! is_admin() ) { printf( '<script async src="%s" data-site="%s"></script>' . "\n", esc_url( $server . '/a.js' ), esc_attr( $site ) ); }
} );

add_shortcode( 'markey_form', function ( $a ) {
	$a = shortcode_atts( array( 'id' => '' ), $a ); $id = preg_replace( '/[^A-Za-z0-9_-]/', '', $a['id'] ); $server = markey_server();
	return $server && $id ? sprintf( '<script async src="%s" data-form="%s"></script>', esc_url( $server . '/f/embed.js' ), esc_attr( $id ) ) : '';
} );
