<?php
/**
 * 404 — never a dead end: search, shop and contact are one tap away.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

get_header();
?>
<div class="pb-container">
	<div class="pb-prose">
		<p class="pb-eyebrow">404</p>
		<h1><?php echo esc_html( pb_t( 'এই পাতাটি খুঁজে পাওয়া যাচ্ছে না', 'We could not find that page' ) ); ?></h1>
		<p><?php echo esc_html( pb_t( 'লিংকটি হয়তো পুরোনো, অথবা পণ্যটি সরিয়ে ফেলা হয়েছে। নিচ থেকে সরাসরি খুঁজে নিন।', 'The link may be old, or the product was removed. Try searching below.' ) ); ?></p>

		<?php get_search_form(); ?>

		<p style="margin-top:20px;display:flex;gap:10px;flex-wrap:wrap;">
			<a class="pb-btn" href="<?php echo esc_url( pb_shop_url() ); ?>"><?php echo esc_html( pb_t( 'সব পণ্য দেখুন', 'Shop all products' ) ); ?></a>
			<a class="pb-btn pb-btn--ghost" href="<?php echo esc_url( home_url( '/' ) ); ?>"><?php echo esc_html( pb_t( 'হোমে ফিরুন', 'Back home' ) ); ?></a>
		</p>
	</div>
</div>
<?php
get_footer();
